const RETRYABLE = new Set([408, 409, 429, 500, 502, 503, 504, 529]);

function isRetryable(err: unknown): boolean {
  const status = (err as { status?: unknown })?.status;
  if (typeof status === "number") return RETRYABLE.has(status);
  // No HTTP status: a network error (connection reset, timeout). Worth another try.
  return err instanceof TypeError || (err as Error)?.name === "APIConnectionError";
}

/** Seconds from a retry-after header, if the error carries one. */
function retryAfterMs(err: unknown): number | null {
  const h = (err as { headers?: unknown })?.headers as
    | { get?: (k: string) => string | null; [k: string]: unknown }
    | undefined;
  const raw = typeof h?.get === "function" ? h.get("retry-after") : (h?.["retry-after"] as string | undefined);
  const secs = raw == null ? NaN : Number(raw);
  return Number.isFinite(secs) && secs >= 0 ? secs * 1000 : null;
}

const MAX_WAIT_MS = 65_000;

/**
 * Runs fn with exponential backoff and counts the retries, so they can be logged.
 * Waits at least as long as a retry-after header asks (free tiers rate-limit per minute).
 * SDK clients are created with their own retries off, otherwise retries would be hidden.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 4,
): Promise<{ value: T; retries: number }> {
  for (let attempt = 0; ; attempt++) {
    try {
      return { value: await fn(), retries: attempt };
    } catch (err) {
      if (attempt >= maxRetries || !isRetryable(err)) {
        (err as { retries?: number }).retries = attempt;
        throw err;
      }
      const backoff = 1000 * 2 ** attempt + Math.random() * 250;
      const delay = Math.min(MAX_WAIT_MS, Math.max(backoff, retryAfterMs(err) ?? 0));
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

/** Measures total time and time to first token around a streaming call. */
export class Stopwatch {
  readonly start = performance.now();
  ttftMs: number | null = null;
  firstToken(): void {
    if (this.ttftMs === null) this.ttftMs = performance.now() - this.start;
  }
  elapsed(): number {
    return performance.now() - this.start;
  }
}
