import type { RunRecord } from "./runlog.ts";

function quantile(xs: number[], q: number): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const secs = (ms: number | null) => (ms === null ? "-" : (ms / 1000).toFixed(1) + "s");
const int = (n: number | null) => (n === null ? "-" : Math.round(n).toLocaleString("en-US"));
const usd = (n: number | null) => (n === null ? "?" : "$" + n.toFixed(4));
const pct = (n: number | null) => (n === null ? "-" : Math.round(n * 100) + "%");

/**
 * One row per agent and task kind (new site, or change at each difficulty).
 * "Cost / good result" is the headline: total spend divided by runs that passed their checks.
 * Tokens are shown but are not comparable across providers (each counts tokens differently).
 */
export function summarize(runs: RunRecord[]): Record<string, string | number>[] {
  const groups = new Map<string, RunRecord[]>();
  for (const r of runs) {
    const task = r.taskType !== "generate" && r.level ? `${r.taskType}:${r.level}` : r.taskType;
    const k = `${r.agentId}\u0000${task}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.entries()].map(([k, rs]) => {
    const [agent, task] = k.split("\u0000");
    const ok = rs.filter((r) => r.ok);
    const good = ok.filter((r) => r.checksPass);
    const costs = rs.map((r) => r.costUsd);
    const totalCost = costs.some((c) => c === null) ? null : costs.reduce<number>((a, c) => a + c!, 0);
    const diffs = ok.flatMap((r) => (r.diffFraction === null ? [] : [r.diffFraction]));
    const cascade = rs.filter((r) => r.escalated != null);
    return {
      agent: agent!,
      task: task!,
      runs: rs.length,
      "ok %": pct(ok.length / rs.length),
      "checks %": pct(good.length / rs.length),
      "made up %": pct(ok.length ? ok.filter((r) => r.madeUp?.length).length / ok.length : null),
      "ttft p50": secs(quantile(ok.flatMap((r) => (r.ttftMs === null ? [] : [r.ttftMs])), 0.5)),
      "time p50": secs(quantile(ok.map((r) => r.totalMs), 0.5)),
      "time p90": secs(quantile(ok.map((r) => r.totalMs), 0.9)),
      "out tok avg": int(mean(ok.map((r) => r.outputTokens))),
      "cost / good result": good.length && totalCost !== null ? usd(totalCost / good.length) : totalCost === null ? "?" : "-",
      "diff avg": diffs.length ? pct(mean(diffs)) : "-",
      escalated: cascade.length ? pct(cascade.filter((r) => r.escalated).length / cascade.length) : "-",
      retries: rs.reduce((n, r) => n + r.retries, 0),
    };
  });
}
