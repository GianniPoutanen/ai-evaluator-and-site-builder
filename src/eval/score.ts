import { readFile } from "node:fs/promises";
import { checkChange, checkGenerated, type CheckResult } from "./checks.ts";
import { gradeDb } from "./db/grader.ts";
import { DB_TASKS } from "./db/tasks.ts";
import { BRIEFS } from "./tasks/briefs.ts";
import { CHANGES } from "./tasks/changes.ts";

const fixtureCache = new Map<string, string>();

export async function loadFixture(name: string): Promise<string> {
  if (!fixtureCache.has(name)) {
    fixtureCache.set(name, await readFile(new URL(`../../fixtures/${name}`, import.meta.url), "utf8"));
  }
  return fixtureCache.get(name)!;
}

/**
 * Scores a page for a task with the current checks. Used by the runner, and by the dashboard
 * to re-score older runs whenever the checks improve. Returns null for an unknown task id.
 */
export async function scoreTask(taskId: string, html: string): Promise<CheckResult | null> {
  const brief = BRIEFS.find((b) => b.id === taskId);
  if (brief) return checkGenerated(brief, html);
  const change = CHANGES.find((c) => c.id === taskId);
  if (change) return checkChange(change, await loadFixture(change.baseSite), html);
  const db = DB_TASKS.find((t) => t.id === taskId);
  if (db) return dbCheckResult(gradeDb(db, html));
  return null;
}

export function dbCheckResult(g: ReturnType<typeof gradeDb>): CheckResult {
  return { pass: g.pass, details: Object.fromEntries(g.outcomes.map((o) => [o.name, o.pass])), madeUp: [] };
}
