import Anthropic from "@anthropic-ai/sdk";
import { costUsd } from "../core/pricing.ts";
import type { LlmClient, LlmRequest, LlmResult } from "../core/types.ts";
import { Stopwatch, withRetry } from "./retry.ts";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/**
 * Claude through the official SDK. Uses streaming so time to first token can be measured.
 * Credentials: ANTHROPIC_API_KEY, or a profile from `ant auth login`.
 *
 * Server-side refusal fallbacks are on ("default" routing): if a safety classifier declines,
 * the API retries on a fallback model and `metrics.model` records which model answered.
 */
export class AnthropicClient implements LlmClient {
  readonly provider = "anthropic";
  readonly model: string;
  readonly #effort: Effort;
  readonly #client = new Anthropic({ maxRetries: 0 });

  constructor(model: string, effort: Effort = "medium") {
    this.model = model;
    this.#effort = effort;
  }

  async complete(req: LlmRequest): Promise<LlmResult> {
    const { value, retries } = await withRetry(async () => {
      const sw = new Stopwatch();
      const stream = this.#client.beta.messages.stream({
        model: this.model,
        max_tokens: req.maxTokens,
        system: req.system,
        messages: [{ role: "user", content: req.prompt }],
        output_config: { effort: this.#effort },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });
      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") sw.firstToken();
      }
      const msg = await stream.finalMessage();
      return { msg, sw };
    });

    const { msg, sw } = value;
    const u = msg.usage;
    const cacheRead = u.cache_read_input_tokens ?? 0;
    const cacheWrite = u.cache_creation_input_tokens ?? 0;
    const usage = {
      // Anthropic's input_tokens excludes cache reads and writes; normalise to "all input".
      inputTokens: u.input_tokens + cacheRead + cacheWrite,
      outputTokens: u.output_tokens,
      cachedInputTokens: cacheRead,
      cacheWriteTokens: cacheWrite,
    };
    const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    return {
      text,
      metrics: {
        provider: this.provider,
        model: msg.model,
        usage,
        ttftMs: sw.ttftMs,
        totalMs: sw.elapsed(),
        retries,
        costUsd: costUsd(this.provider, msg.model, usage),
        stopReason: msg.stop_reason ?? null,
      },
    };
  }
}
