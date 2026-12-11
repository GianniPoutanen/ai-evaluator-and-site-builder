import type { Usage } from "./types.ts";

/** USD per 1M tokens. */
interface Price {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/**
 * Prices change: check each provider's pricing page before trusting the cost column.
 * Claude prices are first-party API rates as of Nov 2026.
 * A model missing from this table gets cost = null ("?" in reports) rather than a guess.
 */
const PRICES: Record<string, Price> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  // Fill these in from https://openai.com/api/pricing and https://ai.google.dev/pricing
  // e.g. "gpt-5-mini": { input: ..., output: ..., cacheRead: ..., cacheWrite: 0 },
  "mock": { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
};

/**
 * Logged as $0. Groq assumes the free plan: on its paid Developer plan, add the models to PRICES
 * and remove "groq" here. OpenRouter is free only for model IDs ending in ":free".
 */
const FREE = new Set(["ollama", "groq"]);

export function costUsd(provider: string, model: string, u: Usage): number | null {
  if (FREE.has(provider)) return 0;
  if (provider === "openrouter" && model.endsWith(":free")) return 0;
  const p = PRICES[model];
  if (!p) return null;
  const uncached = Math.max(0, u.inputTokens - u.cachedInputTokens - u.cacheWriteTokens);
  return (
    (uncached * p.input +
      u.cachedInputTokens * p.cacheRead +
      u.cacheWriteTokens * p.cacheWrite +
      u.outputTokens * p.output) /
    1_000_000
  );
}
