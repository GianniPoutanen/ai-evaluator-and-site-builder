import type { Brief, ChangeTask } from "../core/types.ts";
import { briefFacts, findMadeUpDetailed, lower, structure, visibleText } from "./checks.ts";
import { gradeDb, type DbOutcome } from "./db/grader.ts";
import type { DbTask } from "./db/types.ts";
import type { RunRecord } from "./runlog.ts";

/**
 * provider: the call failed for reasons outside the model (rate limit, outage, bad key).
 * broken: the model answered, but not with a usable page (empty, cut off, refused, not HTML).
 * quality: a usable page that fails a check (missing info, change not applied, made-up facts).
 */
export type FailureGroup = "provider" | "broken" | "quality";

export interface FailureReason {
  kind: string;
  /** One plain-language sentence. */
  text: string;
  /** What the check looked for. */
  expected?: string;
  /** Evidence from the page: the closest text, or where unwanted text still is. */
  found?: string;
}

export interface DiffLine {
  op: "=" | "+" | "-" | "…";
  text: string;
}

export interface Failure {
  group: FailureGroup;
  kinds: string[];
  reasons: FailureReason[];
  /** Change tasks: the edit as added and removed lines, with a little context. */
  diff?: DiffLine[];
  /** The page with invented text wrapped in <mark>, when there is any. */
  highlighted?: string;
}

export const KINDS: Record<FailureGroup, string[]> = {
  provider: ["Rate limited", "Blocked", "Provider error", "Setup / key"],
  broken: ["Empty or not HTML", "Invalid SQL", "Cut off", "Refused", "Unusable plan"],
  quality: [
    "Missing business info", "Change not applied", "Old text left in", "Made-up facts",
    "Missing operation", "Wrong result", "Allowed bad data", "Data lost in migration", "Weak design",
  ],
};

const DB_KIND: Record<DbOutcome["kind"], string> = {
  setup: "Invalid SQL",
  operation: "Missing operation",
  design: "Weak design",
  result: "Wrong result",
  rejects: "Allowed bad data",
  keeps: "Data lost in migration",
};

/** Database answers: every failed grader outcome becomes a reason, with what was expected and what happened. */
function explainDb(r: RunRecord, sql: string, task: DbTask, stopReasons: FailureReason[]): Failure | null {
  const g = gradeDb(task, sql);
  const failed = g.outcomes.filter((o) => !o.pass);
  if (!failed.length && !stopReasons.length) return null;
  const reasons: FailureReason[] = [...stopReasons];
  for (const o of failed) {
    // A check that could not run because an operation is missing says nothing about refusing bad data.
    const kind = o.blocked ? "Missing operation" : DB_KIND[o.kind];
    reasons.push({ kind, text: o.blocked ? `${o.name} (could not be tested).` : o.name + ".", expected: o.expected, found: o.found });
  }
  const broken = reasons.some((x) => x.kind === "Invalid SQL" || x.kind === "Cut off" || x.kind === "Refused");
  return { group: broken ? "broken" : "quality", kinds: [...new Set(reasons.map((x) => x.kind))], reasons };
}

const STOP_CUT = new Set(["max_tokens", "length", "MAX_TOKENS"]);
const STOP_REFUSED = new Set(["refusal", "content_filter", "SAFETY", "RECITATION", "PROHIBITED_CONTENT"]);

function classifyError(r: RunRecord): { group: FailureGroup; kind: string; text: string } {
  const msg = r.error ?? "";
  const status = r.errorStatus ?? Number(msg.match(/^(\d{3})\b/)?.[1] ?? NaN);
  if (status === 429 || /rate.?limit/i.test(msg)) {
    return { group: "provider", kind: "Rate limited", text: `The provider refused the request: too many requests (HTTP 429), after ${r.retries} retries.` };
  }
  if (status === 403) {
    return { group: "provider", kind: "Blocked", text: "The provider blocked the request (HTTP 403). On free tiers this usually means the daily allowance is used up or the network is blocked." };
  }
  if (status === 401 || /api.?key|not set|unauthori[sz]ed|authentication/i.test(msg)) {
    return { group: "provider", kind: "Setup / key", text: "The request was not allowed: the API key is missing or wrong." };
  }
  if (/JSON|Unexpected token|Plan has no sections/i.test(msg)) {
    return { group: "broken", kind: "Unusable plan", text: "The planning step did not return a usable JSON plan, so no page was built." };
  }
  return { group: "provider", kind: "Provider error", text: `The call failed${Number.isFinite(status) ? ` (HTTP ${status})` : ""} after ${r.retries} retries.` };
}

/**
 * Best approximate match of `needle` anywhere in `hay` (Sellers' algorithm: edit distance where the
 * match may start and end anywhere). Returns the matched snippet with some context and a 0..1 score.
 */
export function closest(needle: string, hay: string): { snippet: string; score: number } {
  const a = lower(needle);
  const b = lower(hay);
  if (!a || !b) return { snippet: "", score: 0 };
  const m = a.length;
  let prev = new Uint16Array(m + 1).map((_, i) => i);
  let cur = new Uint16Array(m + 1);
  let best = m + 1;
  let bestEnd = 0;
  for (let j = 1; j <= b.length; j++) {
    cur[0] = 0;
    for (let i = 1; i <= m; i++) {
      cur[i] = Math.min(prev[i]! + 1, cur[i - 1]! + 1, prev[i - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    if (cur[m]! < best) {
      best = cur[m]!;
      bestEnd = j;
    }
    [prev, cur] = [cur, prev];
  }
  const start = Math.max(0, bestEnd - m);
  const snippet = hay.slice(Math.max(0, start - 25), Math.min(hay.length, bestEnd + 25)).replace(/\s+/g, " ").trim();
  return { snippet, score: 1 - best / m };
}

/** Where `needle` occurs in `hay`, with context. */
function around(needle: string, hay: string): string {
  const i = lower(hay).indexOf(lower(needle));
  return i < 0 ? "" : hay.slice(Math.max(0, i - 30), i + needle.length + 30).replace(/\s+/g, " ").trim();
}

const looksLikeMarkup = (s: string) => /[<>="#:{}]/.test(s);

function evidenceFor(expected: string, html: string, text: string): string {
  const { snippet, score } = closest(expected, looksLikeMarkup(expected) ? html : text);
  return score >= 0.6 ? `Closest on the page: “${snippet}”` : "Nothing similar on the page.";
}

/** Line diff with 2 lines of context around each change; long unchanged stretches collapse to "…". */
export function lineDiff(a: string, b: string): DiffLine[] {
  const A = a.trimEnd().split("\n").map((l) => l.trimEnd());
  const B = b.trimEnd().split("\n").map((l) => l.trimEnd());
  const n = A.length;
  const m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      L[i]![j] = A[i]!.trim() === B[j]!.trim() ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
    }
  }
  const ops: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i]!.trim() === B[j]!.trim()) {
      ops.push({ op: "=", text: B[j]! });
      i++;
      j++;
    } else if (j < m && (i >= n || L[i]![j + 1]! >= L[i + 1]![j]!)) {
      ops.push({ op: "+", text: B[j++]! });
    } else {
      ops.push({ op: "-", text: A[i++]! });
    }
  }
  const keep = ops.map((o, k) => o.op !== "=" || ops.slice(Math.max(0, k - 2), k + 3).some((x) => x.op !== "="));
  const out: DiffLine[] = [];
  let skipped = 0;
  ops.forEach((o, k) => {
    if (keep[k]) {
      if (skipped) out.push({ op: "…", text: `${skipped} unchanged line${skipped === 1 ? "" : "s"}` });
      skipped = 0;
      out.push(o);
    } else skipped++;
  });
  if (skipped) out.push({ op: "…", text: `${skipped} unchanged line${skipped === 1 ? "" : "s"}` });
  return out.slice(0, 400);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Wraps each invented text in <mark>, in text nodes only (never inside tags, <style> or <script>). */
function highlight(html: string, matches: string[]): string {
  const res = matches
    .filter((m) => m.length >= 2)
    .map((m) => new RegExp(escapeRe(m).replace(/\s+/g, "\\s+"), "gi"));
  let inRaw = false;
  let hits = 0;
  const parts = html.split(/(<[^>]+>)/).map((part) => {
    if (part.startsWith("<")) {
      if (/^<(style|script|title)\b/i.test(part)) inRaw = true;
      else if (/^<\/(style|script|title)>/i.test(part)) inRaw = false;
      return part;
    }
    if (inRaw) return part;
    let out = part;
    for (const re of res) {
      out = out.replace(re, (x) => {
        hits++;
        return `<mark data-madeup>${x}</mark>`;
      });
    }
    return out;
  });
  if (!hits) return html;
  const style = `<style>mark[data-madeup]{background:#ffe066;color:#191919;outline:2px solid #dc3c3d;outline-offset:1px}</style>`;
  const joined = parts.join("");
  return /<\/head>/i.test(joined) ? joined.replace(/<\/head>/i, `${style}</head>`) : style + joined;
}

/**
 * Explains why a run failed, with evidence. Returns null for a run that passed.
 * Re-derives each reason from the task definition, so the wording does not depend on check names.
 */
export function explainFailure(
  r: RunRecord,
  html: string | null,
  task: { brief?: Brief; change?: ChangeTask; base?: string; db?: DbTask },
): Failure | null {
  if (!r.ok) {
    const e = classifyError(r);
    return { group: e.group, kinds: [e.kind], reasons: [{ kind: e.kind, text: e.text, found: r.error ?? undefined }] };
  }
  if (html === null) return null;
  const reasons: FailureReason[] = [];
  const stops = r.stopReasons ?? [];

  // Broken output: the answer is not a usable page.
  if (stops.some((s) => STOP_REFUSED.has(s))) {
    reasons.push({ kind: "Refused", text: "The model declined to answer (stop reason: refusal or safety filter)." });
  }
  if (stops.some((s) => STOP_CUT.has(s))) {
    reasons.push({ kind: "Cut off", text: `The answer hit the output length limit and was cut off (${r.outputTokens.toLocaleString("en-US")} tokens).` });
  }
  if (task.db) return explainDb(r, html, task.db, reasons);
  const text = visibleText(html);
  const st = structure(html);
  if (html.trim().length < 200 || !st.doctype || !st.closesHtml) {
    const stopNote = stops.length ? `stop reason: ${stops.join(", ")}` : "stop reason was not recorded for this run";
    reasons.push({
      kind: "Empty or not HTML",
      text: `The answer is not a complete HTML page (${html.trim().length.toLocaleString("en-US")} characters, ${r.outputTokens.toLocaleString("en-US")} output tokens; ${stopNote}).`,
      found: html.trim().slice(0, 160) || "(empty)",
    });
  } else {
    if (!st.hasTitle) reasons.push({ kind: "Empty or not HTML", text: "The page has no <title>." });
    if (!st.noCodeFence) reasons.push({ kind: "Empty or not HTML", text: "The page still contains a ``` code fence from the model's reply." });
  }
  if (reasons.length) return { group: "broken", kinds: [...new Set(reasons.map((x) => x.kind))], reasons };

  // Quality: a usable page that fails a check.
  let allowed = "";
  if (task.brief) {
    const b = task.brief;
    allowed = briefFacts(b);
    const street = b.address.split(",")[0]!;
    const need: [string, string, boolean][] = [
      ["business name", b.businessName, lower(text).includes(lower(b.businessName))],
      ["phone number", b.phone, text.replace(/\D/g, "").includes(b.phone.replace(/\D/g, ""))],
      ["street address", street, lower(text).includes(lower(street))],
    ];
    for (const [what, value, present] of need) {
      if (!present) reasons.push({ kind: "Missing business info", text: `The ${what} from the brief is not on the page.`, expected: value, found: evidenceFor(value, html, text) });
    }
  }
  if (task.change && task.base) {
    const c = task.change;
    allowed = `${task.base}\n${c.request}`;
    const h = lower(html);
    for (const s of c.expect.contains ?? []) {
      if (!h.includes(lower(s))) reasons.push({ kind: "Change not applied", text: "Expected text is missing.", expected: s, found: evidenceFor(s, html, text) });
    }
    if (c.expect.containsAny && !c.expect.containsAny.some((s) => h.includes(lower(s)))) {
      reasons.push({
        kind: "Change not applied",
        text: "None of the accepted forms is on the page.",
        expected: c.expect.containsAny.join("  or  "),
        found: evidenceFor(c.expect.containsAny[0]!, html, text),
      });
    }
    for (const [s, n] of Object.entries(c.expect.countAtLeast ?? {})) {
      const count = h.split(lower(s)).length - 1;
      if (count < n) reasons.push({ kind: "Change not applied", text: `Expected at least ${n} × ${s}, found ${count}.`, expected: `${s} × ${n}` });
    }
    for (const s of c.expect.notContains ?? []) {
      if (h.includes(lower(s))) reasons.push({ kind: "Old text left in", text: "Text that should be gone is still on the page.", expected: `no “${s}”`, found: `Still there: “${around(s, looksLikeMarkup(s) ? html : text)}”` });
    }
  }

  const madeUp = allowed ? findMadeUpDetailed(allowed, html) : [];
  for (const f of madeUp) reasons.push({ kind: "Made-up facts", text: "Not in the brief or the request.", found: f.label });

  if (!reasons.length) return null;
  const failure: Failure = { group: "quality", kinds: [...new Set(reasons.map((x) => x.kind))], reasons };
  if (task.change && task.base) failure.diff = lineDiff(task.base, html);
  if (madeUp.length) failure.highlighted = highlight(html, madeUp.map((f) => f.match));
  return failure;
}
