import type { Brief, ChangeTask } from "../core/types.ts";

export interface CheckResult {
  pass: boolean;
  /** Each named check: true = passed. */
  details: Record<string, boolean>;
  /** Change tasks only: share of lines that differ from the base page (0 = identical, 1 = rewritten). */
  diffFraction?: number;
  /** Facts on the page that the brief (or base page + request) does not support. */
  madeUp: string[];
}

/**
 * Lower case, with lookalike characters folded together: models often write non-breaking or
 * Unicode hyphens (Wi‑Fi), en dashes in ranges (9:00–14:00), curly quotes and non-breaking spaces.
 */
export const lower = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u00a0\u2007\u202f]/g, " ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"');
const digits = (s: string) => s.replace(/\D/g, "");

/** Text with tags removed and entities decoded, for checks on what a visitor reads. */
export function visibleText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/&copy;/g, "©").replace(/&mdash;/g, "—").replace(/&ndash;/g, "–").replace(/&pound;/g, "£").replace(/&euro;/g, "€")
    .replace(/\s+/g, " ");
}

export function structure(html: string): Record<string, boolean> {
  return {
    doctype: /^\s*<!DOCTYPE html>/i.test(html),
    closesHtml: /<\/html>\s*$/i.test(html),
    hasTitle: /<title>[^<]+<\/title>/i.test(html),
    noCodeFence: !html.includes("```"),
  };
}

export function briefFacts(b: Brief): string {
  return [b.businessName, b.kind, b.phone, b.address, b.hours, b.description, ...b.services].join("\n");
}

// Spaces only, not \s: a newline must not join a phone number to the next line's digits.
const PHONE = /\+?\d[\d ().-]{6,}\d/g;

/**
 * Finds facts a model invented: contact details, prices, years, ratings, reviews, awards and
 * numeric claims that do not appear in `allowed` (the brief, or the base page plus the request).
 * Deliberately simple pattern matching, so every finding can be explained; it misses invented prose
 * ("our friendly team") and can flag a harmless phrase, so findings are listed for a human to read.
 */
export function findMadeUp(allowed: string, html: string): string[] {
  return findMadeUpDetailed(allowed, html).map((f) => f.label);
}

export interface MadeUpFinding {
  /** "kind: context", shown to people. */
  label: string;
  /** The exact invented text, for highlighting it on the page. */
  match: string;
}

export function findMadeUpDetailed(allowed: string, html: string): MadeUpFinding[] {
  const text = visibleText(html);
  const ok = lower(allowed);
  const okText = lower(visibleText(allowed));
  const has = (s: string) => ok.includes(lower(s)) || okText.includes(lower(s));
  const found = new Map<string, MadeUpFinding>();
  const add = (kind: string, context: string, match = context) => {
    const label = `${kind}: ${context.trim().slice(0, 60)}`;
    if (!found.has(label)) found.set(label, { label, match: match.trim() });
  };

  // Emails anywhere, including mailto: links. Form placeholders and example.com addresses are not contact details.
  const noPlaceholders = html.replace(/\splaceholder="[^"]*"/gi, "");
  for (const m of noPlaceholders.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) {
    if (!has(m[0]) && !/@example\.(com|org|net)$/i.test(m[0])) add("email", m[0]);
  }

  // Phone numbers in the text and tel: links. A number counts as given if its digits match a given number.
  const okPhones = [...allowed.matchAll(PHONE)].map((m) => digits(m[0])).filter((d) => d.length >= 7);
  const tel = [...html.matchAll(/href="tel:([^"]+)"/gi)].map((m) => m[1]).join(" ");
  for (const m of `${text} ${tel}`.matchAll(PHONE)) {
    const d = digits(m[0]);
    if (d.length < 7 || d.length > 15) continue;
    // Containment both ways: a +1 country code, or a neighbouring digit picked up by the pattern, still matches.
    if (!okPhones.some((p) => d.includes(p) || p.includes(d))) add("phone", m[0]);
  }

  // Prices with a currency sign or code.
  for (const m of text.matchAll(/(?:[$£€]\s?\d[\d,.]*|\b\d[\d,.]*\s?(?:€|eur|usd|gbp)\b)/gi)) {
    const num = m[0].replace(/[^\d.,]/g, "").replace(/[.,]$/, "");
    if (!has(num)) add("price", m[0]);
  }

  // Years ("since 2009", "est. 1998"). Copyright years are allowed.
  for (const m of text.matchAll(/\b(19[5-9]\d|20[0-4]\d)\b/g)) {
    const before = text.slice(Math.max(0, m.index! - 12), m.index!);
    if (/©|copyright|&copy;/i.test(before) || has(m[0])) continue;
    add("year", text.slice(Math.max(0, m.index! - 15), m.index! + 4), m[0]);
  }

  // Ratings, reviews, testimonials, awards and numeric claims.
  const patterns: [string, RegExp][] = [
    ["rating", /★|⭐|\b\d(?:\.\d)?\s*(?:\/\s*5|out of 5|stars?)\b/gi],
    ["reviews", /\b(?:testimonials?|what (?:our )?(?:customers|clients|patients|guests|people|parents|students) (?:say|are saying)|\d[\d,]*\+?\s*(?:reviews|ratings))\b/gi],
    ["award", /\b(?:award[- ]winning|awards?|voted (?:the )?best|best (?:in|of) (?:town|the)|no\.\s?1|#1)\b/gi],
    ["claim", /\b\d[\d,]*\+?\s*(?:happy |satisfied |loyal )?(?:customers|clients|patients|students|members|families|couples|weddings|jobs|projects)\b/gi],
    ["claim", /\b\d+\+?\s*years?\b(?: of)?(?: experience)?/gi],
  ];
  for (const [kind, re] of patterns) {
    for (const m of text.matchAll(re)) {
      // A numeric claim is supported when its number is in the brief ("15 years of experience" vs "for 15 years").
      const num = kind === "claim" ? m[0].match(/\d[\d,]*/)?.[0] : undefined;
      if (num ? new RegExp(`\\b${num}\\b`).test(okText) : has(m[0])) continue;
      add(kind, text.slice(Math.max(0, m.index! - 20), m.index! + m[0].length + 10), m[0]);
    }
  }

  // A quotation followed by an attribution reads as a customer testimonial.
  for (const m of text.matchAll(/[“"]([^”"]{25,300})[”"]\s*[—–-]\s*[A-Z][\w.]*/g)) if (!has(m[1]!)) add("testimonial", m[0], m[1]!);

  return [...found.values()];
}

export function checkGenerated(brief: Brief, html: string): CheckResult {
  const text = visibleText(html);
  const street = brief.address.split(",")[0]!;
  const madeUp = findMadeUp(briefFacts(brief), html);
  const details = {
    ...structure(html),
    hasName: lower(text).includes(lower(brief.businessName)),
    hasPhone: digits(text).includes(digits(brief.phone)),
    hasAddress: lower(text).includes(lower(street)),
    noMadeUpContent: madeUp.length === 0,
  };
  return { pass: Object.values(details).every(Boolean), details, madeUp };
}

export function checkChange(task: ChangeTask, base: string, html: string): CheckResult {
  const h = lower(html);
  const details: Record<string, boolean> = { ...structure(html) };
  for (const s of task.expect.contains ?? []) details[`has "${s}"`] = h.includes(lower(s));
  for (const s of task.expect.notContains ?? []) details[`no "${s}"`] = !h.includes(lower(s));
  if (task.expect.containsAny) {
    details[`has one of "${task.expect.containsAny.join('" | "')}"`] = task.expect.containsAny.some((s) => h.includes(lower(s)));
  }
  for (const [s, n] of Object.entries(task.expect.countAtLeast ?? {})) {
    details[`"${s}" ×${n}+`] = h.split(lower(s)).length - 1 >= n;
  }
  // New facts must come from the base page or the request itself.
  const madeUp = findMadeUp(`${base}\n${task.request}`, html);
  details.noMadeUpContent = madeUp.length === 0;
  return { pass: Object.values(details).every(Boolean), details, diffFraction: lineDiffFraction(base, html), madeUp };
}

/**
 * The check a cascade can run in production, where no expected answer exists:
 * a complete page, something actually changed (for edits), and no invented facts.
 */
export function gateGenerated(brief: Brief, html: string): boolean {
  return checkGenerated(brief, html).pass;
}
export function gateChange(base: string, request: string, html: string): boolean {
  return (
    Object.values(structure(html)).every(Boolean) &&
    lineDiffFraction(base, html) > 0 &&
    findMadeUp(`${base}\n${request}`, html).length === 0
  );
}

/** 1 - 2·LCS / (a + b) over trimmed, non-empty lines. Cheap and good enough for one-page sites. */
export function lineDiffFraction(a: string, b: string): number {
  const A = a.split("\n").map((l) => l.trim()).filter(Boolean);
  const B = b.split("\n").map((l) => l.trim()).filter(Boolean);
  if (A.length + B.length === 0) return 0;
  let prev = new Uint32Array(B.length + 1);
  let cur = new Uint32Array(B.length + 1);
  for (let i = 1; i <= A.length; i++) {
    for (let j = 1; j <= B.length; j++) {
      cur[j] = A[i - 1] === B[j - 1] ? prev[j - 1]! + 1 : Math.max(prev[j]!, cur[j - 1]!);
    }
    [prev, cur] = [cur, prev];
  }
  return 1 - (2 * prev[B.length]!) / (A.length + B.length);
}
