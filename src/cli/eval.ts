import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { allAgents } from "../agents/registry.ts";
import { buildDashboard } from "../dashboard/build.ts";
import type { AgentOutput, SiteAgent } from "../core/types.ts";
import { checkChange, checkGenerated, type CheckResult } from "../eval/checks.ts";
import { appendRun, saveOutput, sumCalls, type RunRecord } from "../eval/runlog.ts";
import { summarize } from "../eval/summary.ts";
import { dbJob, gradeDb } from "../eval/db/grader.ts";
import { DB_TASKS } from "../eval/db/tasks.ts";
import type { Suite } from "../eval/runlog.ts";
import { dbCheckResult } from "../eval/score.ts";
import { BRIEFS } from "../eval/tasks/briefs.ts";
import { CHANGES } from "../eval/tasks/changes.ts";

const { values: args } = parseArgs({
  options: {
    agents: { type: "string", short: "a" },
    suite: { type: "string", short: "s", default: "site" },
    tasks: { type: "string", short: "t", default: "all" },
    limit: { type: "string", short: "n" },
    repeat: { type: "string", short: "r", default: "1" },
    level: { type: "string", short: "l" },
    list: { type: "boolean", default: false },
  },
});

const registry = allAgents();

if (args.list) {
  for (const a of registry) console.log(`${a.id.padEnd(21)} ${a.description}`);
  process.exit(0);
}

/**
 * Agents must be named: a run with no --agents does nothing, so paid models never run by default.
 */
function pickAgents(): SiteAgent[] {
  if (!args.agents) {
    console.error("Name the agents to run, e.g. --agents groq,claude-haiku (or --agents mock to test for free).\n");
    for (const a of registry) console.error(`  ${a.id.padEnd(21)} ${a.description}`);
    process.exit(1);
  }
  const ids = args.agents.split(",").map((s) => s.trim()).filter(Boolean);
  const unknown = ids.filter((id) => !registry.some((a) => a.id === id));
  if (unknown.length) throw new Error(`Unknown agent(s): ${unknown.join(", ")}. See npm run agents.`);
  return ids.map((id) => registry.find((a) => a.id === id)!);
}

interface Job {
  suite: Suite;
  taskType: RunRecord["taskType"];
  taskId: string;
  level: string | null;
  run: (a: SiteAgent) => Promise<AgentOutput>;
  check: (html: string) => CheckResult;
}

async function buildJobs(): Promise<Job[]> {
  const limit = args.limit ? Number(args.limit) : Infinity;
  const levels = args.level ? args.level.split(",") : null;
  const jobs: Job[] = [];
  if (args.suite === "db") {
    const ids = args.tasks === "all" ? null : args.tasks!.split(",");
    for (const t of DB_TASKS.filter((t) => (!levels || levels.includes(t.level)) && (!ids || ids.includes(t.id))).slice(0, limit)) {
      const job = dbJob(t);
      jobs.push({ suite: "db", taskType: t.kind, taskId: t.id, level: t.level, run: (a) => a.runText(job), check: (sql) => dbCheckResult(gradeDb(t, sql)) });
    }
    if (jobs.length === 0) throw new Error(`No database tasks match (--tasks takes all or task ids like db01-contacts)`);
    return jobs;
  }
  if (args.suite !== "site") throw new Error(`--suite must be site or db (got "${args.suite}")`);
  if (args.tasks === "all" || args.tasks === "generate") {
    for (const b of BRIEFS.slice(0, limit)) {
      jobs.push({ suite: "site", taskType: "generate", taskId: b.id, level: null, run: (a) => a.generateSite(b), check: (h) => checkGenerated(b, h) });
    }
  }
  if (args.tasks === "all" || args.tasks === "change") {
    const bases = new Map<string, string>();
    for (const c of CHANGES.filter((c) => !levels || levels.includes(c.level)).slice(0, limit)) {
      if (!bases.has(c.baseSite)) {
        bases.set(c.baseSite, await readFile(new URL(`../../fixtures/${c.baseSite}`, import.meta.url), "utf8"));
      }
      const base = bases.get(c.baseSite)!;
      jobs.push({ suite: "site", taskType: "change", taskId: c.id, level: c.level, run: (a) => a.applyChange(base, c.request), check: (h) => checkChange(c, base, h) });
    }
  }
  if (jobs.length === 0) throw new Error(`--tasks must be generate, change or all (got "${args.tasks}")`);
  return jobs;
}

const fmtS = (ms: number | null) => (ms === null ? "  -  " : `${(ms / 1000).toFixed(1)}s`.padStart(5));

async function runOne(agent: SiteAgent, job: Job, batchId: string): Promise<RunRecord> {
  const runId = randomUUID();
  const common = { runId, batchId, agentId: agent.id, provider: agent.provider, suite: job.suite, taskType: job.taskType, taskId: job.taskId, level: job.level };
  const start = performance.now();
  try {
    const out = await job.run(agent);
    const totalMs = performance.now() - start;
    const s = sumCalls(out.calls);
    const check = job.check(out.output);
    return {
      ...common, ts: new Date().toISOString(), model: s.model ?? "?", ok: true, error: null,
      errorStatus: null, stopReasons: s.stopReasons,
      totalMs, ttftMs: s.ttftMs, calls: s.calls, retries: s.retries, inputTokens: s.inputTokens,
      outputTokens: s.outputTokens, cachedInputTokens: s.cachedInputTokens, costUsd: s.costUsd,
      checksPass: check.pass, checks: check.details, diffFraction: check.diffFraction ?? null,
      madeUp: check.madeUp, escalated: out.escalated ?? null,
      outputPath: await saveOutput(runId, out.output, job.suite),
    };
  } catch (err) {
    // A failed call may still have been billed; its usage is unknown here, so cost is logged as 0.
    return {
      ...common, ts: new Date().toISOString(), model: "?", ok: false,
      error: String((err as Error)?.message ?? err).slice(0, 500), totalMs: performance.now() - start,
      errorStatus: typeof (err as { status?: unknown }).status === "number" ? (err as { status: number }).status : null,
      stopReasons: [],
      ttftMs: null, calls: 0, retries: (err as { retries?: number }).retries ?? 0, inputTokens: 0,
      outputTokens: 0, cachedInputTokens: 0, costUsd: 0, checksPass: null, checks: null,
      diffFraction: null, madeUp: null, escalated: null, outputPath: null,
    };
  }
}

function printRun(r: RunRecord): void {
  const failed = r.checks ? Object.entries(r.checks).filter(([k, v]) => !v && k !== "noMadeUpContent").map(([k]) => k) : [];
  if (r.madeUp?.length) failed.push(`made up: ${r.madeUp.join("; ")}`);
  const status = !r.ok ? `ERROR ${r.error}` : r.checksPass ? "pass" : `FAIL ${failed.join(", ")}`;
  const cost = r.costUsd === null ? "?" : `$${r.costUsd.toFixed(4)}`;
  const diff = (r.diffFraction === null ? "" : `diff ${Math.round(r.diffFraction * 100)}%  `) + (r.escalated ? "escalated  " : "");
  console.log(
    `${r.agentId.padEnd(20)} ${r.taskId.padEnd(24)} ttft ${fmtS(r.ttftMs)}  total ${fmtS(r.totalMs)}  ` +
      `in ${String(r.inputTokens).padStart(6)}  out ${String(r.outputTokens).padStart(6)}  ${cost.padStart(8)}  ${diff}${status}`,
  );
}

async function main() {
  const agents = pickAgents();
  const jobs = await buildJobs();
  const repeat = Number(args.repeat);
  const batchId = new Date().toISOString().replace(/[:.]/g, "-");
  const records: RunRecord[] = [];
  console.log(`Batch ${batchId}: ${agents.map((a) => a.id).join(", ")} × ${jobs.length} tasks × ${repeat}\n`);

  // Sequential on purpose: parallel runs compete for rate limits and skew the latency numbers.
  for (const agent of agents) {
    for (let rep = 0; rep < repeat; rep++) {
      for (const job of jobs) {
        const rec = await runOne(agent, job, batchId);
        records.push(rec);
        await appendRun(rec);
        printRun(rec);
      }
    }
  }

  console.log("\nSummary (cost per good result is the headline; tokens are not comparable across providers):");
  console.table(summarize(records));
  console.log("Runs logged to runs/runs.jsonl, answers saved in runs/outputs/.");
  await buildDashboard();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
