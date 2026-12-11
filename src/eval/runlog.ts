import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CallMetrics } from "../core/types.ts";

export const RUNS_DIR = "runs";

export type Suite = "site" | "db";
/** File extension of saved answers, per suite. */
export const OUTPUT_EXT: Record<Suite, string> = { site: "html", db: "sql" };
const LOG = join(RUNS_DIR, "runs.jsonl");

/** One row per agent × task attempt. Same columns as schema.sql, so it can go to D1 unchanged. */
export interface RunRecord {
  runId: string;
  batchId: string;
  ts: string;
  agentId: string;
  provider: string;
  model: string;
  /** Which test suite: "site" (websites) or "db" (database design). Older records have none: read as "site". */
  suite: Suite;
  taskType: "generate" | "change" | "schema" | "migration";
  taskId: string;
  /** Change and database tasks: easy, medium or hard. null for new sites. */
  level: string | null;
  ok: boolean;
  error: string | null;
  /** HTTP status of the error, when the provider returned one (429 = rate limit, 401 = bad key...). */
  errorStatus: number | null;
  /** Why each model call stopped, e.g. ["end_turn"], ["max_tokens"], ["refusal"]. */
  stopReasons: string[];
  /** Wall time for the whole task (parallel calls overlap, so this is not the sum of calls). */
  totalMs: number;
  /** Time to first token of the first call. */
  ttftMs: number | null;
  calls: number;
  retries: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  costUsd: number | null;
  checksPass: boolean | null;
  checks: Record<string, boolean> | null;
  diffFraction: number | null;
  /** Facts on the page that the brief does not support (see findMadeUp). */
  madeUp: string[] | null;
  /** Cascade agents: whether the strong model was used. null for other agents. */
  escalated: boolean | null;
  outputPath: string | null;
}

export function sumCalls(calls: CallMetrics[]) {
  const costs = calls.map((c) => c.costUsd);
  return {
    calls: calls.length,
    retries: calls.reduce((n, c) => n + c.retries, 0),
    inputTokens: calls.reduce((n, c) => n + c.usage.inputTokens, 0),
    outputTokens: calls.reduce((n, c) => n + c.usage.outputTokens, 0),
    cachedInputTokens: calls.reduce((n, c) => n + c.usage.cachedInputTokens, 0),
    costUsd: costs.some((c) => c === null) ? null : costs.reduce<number>((n, c) => n + c!, 0),
    ttftMs: calls[0]?.ttftMs ?? null,
    stopReasons: calls.map((c) => c.stopReason ?? "unknown"),
    // A cascade that escalated shows "cheap → strong".
    model: calls.length ? [...new Set(calls.map((c) => c.model))].join(" → ") : undefined,
  };
}

export async function saveOutput(runId: string, output: string, suite: Suite = "site"): Promise<string> {
  const dir = join(RUNS_DIR, "outputs");
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${runId}.${OUTPUT_EXT[suite]}`);
  await writeFile(path, output, "utf8");
  return path;
}

export async function appendRun(r: RunRecord): Promise<void> {
  await mkdir(RUNS_DIR, { recursive: true });
  await appendFile(LOG, JSON.stringify(r) + "\n", "utf8");
}

export async function readRuns(): Promise<RunRecord[]> {
  const text = await readFile(LOG, "utf8").catch(() => "");
  return text.split("\n").filter(Boolean).map((l) => JSON.parse(l) as RunRecord);
}
