import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { briefText } from "../agents/prompts.ts";
import { RUNS_DIR, readRuns } from "../eval/runlog.ts";
import { explainFailure, type Failure } from "../eval/failures.ts";
import { loadFixture, scoreTask } from "../eval/score.ts";
import { BRIEFS } from "../eval/tasks/briefs.ts";
import { checkNames, gradeDb } from "../eval/db/grader.ts";
import { DB_TASKS } from "../eval/db/tasks.ts";
import { OUTPUT_EXT } from "../eval/runlog.ts";
import { CHANGES } from "../eval/tasks/changes.ts";

/**
 * Builds runs/dashboard.html: one self-contained page with the run log, every generated page,
 * the task texts and the original page for change tasks embedded, so it opens straight from disk
 * and can be sent to someone as a single file. Re-run after each eval to refresh it.
 */
export async function buildDashboard(): Promise<string> {
  const runs = await readRuns();

  // Re-score every saved page with the current checks, so older runs benefit from new checks
  // (difficulty levels, made-up content). The run log itself keeps the scores from run time.
  const pages: Record<string, string> = {};
  /** Database runs: every check with its result, for the checks matrix. */
  const dbChecks: Record<string, { name: string; kind: string; pass: boolean; expected?: string; found?: string }[]> = {};
  const failures: Record<string, Failure> = {};
  let rescored = 0;
  for (const r of runs) {
    const change = CHANGES.find((c) => c.id === r.taskId);
    const brief = BRIEFS.find((b) => b.id === r.taskId);
    const db = DB_TASKS.find((t) => t.id === r.taskId);
    const taskCtx = { brief, change, db, base: change ? await loadFixture(change.baseSite) : undefined };
    r.suite ??= "site";
    r.level = change?.level ?? db?.level ?? null;
    r.madeUp ??= null;
    r.escalated ??= null;
    r.stopReasons ??= [];
    r.errorStatus ??= null;
    if (!r.ok) {
      const f = explainFailure(r, null, taskCtx);
      if (f) failures[r.runId] = f;
      continue;
    }
    try {
      pages[r.runId] = await readFile(join(RUNS_DIR, "outputs", `${r.runId}.${OUTPUT_EXT[r.suite]}`), "utf8");
    } catch {
      continue; // Output missing (deleted or moved): the dashboard shows "page not found".
    }
    const score = await scoreTask(r.taskId, pages[r.runId]!);
    if (score) {
      r.checks = score.details;
      r.checksPass = score.pass;
      r.diffFraction = score.diffFraction ?? null;
      r.madeUp = score.madeUp;
      rescored++;
    }
    if (db) dbChecks[r.runId] = gradeDb(db, pages[r.runId]!).outcomes;
    const f = explainFailure(r, pages[r.runId]!, taskCtx);
    if (f) failures[r.runId] = f;
  }

  const fixtures: Record<string, string> = {};
  for (const c of CHANGES) {
    fixtures[c.baseSite] ??= await readFile(new URL(`../../fixtures/${c.baseSite}`, import.meta.url), "utf8");
  }

  const tasks: Record<string, { suite: string; type: string; title: string; text: string; base?: string; level?: string; checks?: { name: string; kind: string }[]; existing?: string }> = {};
  for (const b of BRIEFS) tasks[b.id] = { suite: "site", type: "generate", title: b.businessName, text: briefText(b) };
  for (const c of CHANGES) tasks[c.id] = { suite: "site", type: "change", title: c.request, text: c.request, base: c.baseSite, level: c.level };
  for (const t of DB_TASKS) {
    const ops = t.operations.map((o) => `${o.name}(${o.params.join(", ")}): ${o.does}`).join("\n");
    tasks[t.id] = {
      suite: "db", type: t.kind, title: t.title, level: t.level,
      text: `${t.request}\n\nOperations:\n${ops}`,
      existing: t.base ? `${t.base.schema}\n\n${t.base.seed}` : undefined,
      // Every check the grader runs, in order, so the matrix has a row even where a run stopped early.
      checks: checkNames(t),
    };
  }

  // Keep embedded JSON from closing the <script> element it sits in.
  const embed = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

  const template = await readFile(new URL("./template.html", import.meta.url), "utf8");
  const html = template
    .replace("/*__DATA__*/", () => embed(runs))
    .replace("/*__PAGES__*/", () => embed(pages))
    .replace("/*__TASKS__*/", () => embed({ tasks, fixtures }))
    .replace("/*__FAILURES__*/", () => embed(failures))
    .replace("/*__DBCHECKS__*/", () => embed(dbChecks))
    .replace("/*__GENERATED__*/", new Date().toISOString());
  await mkdir(RUNS_DIR, { recursive: true });
  const out = join(RUNS_DIR, "dashboard.html");
  await writeFile(out, html, "utf8");
  const mb = (Buffer.byteLength(html) / 1e6).toFixed(1);
  console.log(`Wrote ${out} (${runs.length} runs, ${Object.keys(pages).length} pages, ${rescored} re-scored, ${mb} MB). Open it in a browser.`);
  return out;
}
