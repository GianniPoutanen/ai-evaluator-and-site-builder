import OpenAI from "openai";
import { costUsd } from "../core/pricing.ts";
import type { LlmClient, LlmRequest, LlmResult } from "../core/types.ts";
import { Stopwatch, withRetry } from "./retry.ts";

export interface OpenAICompatibleOptions {
  /** Name used in logs and the price table. Default "openai". */
  provider?: string;
  /** Server address for OpenAI-compatible providers, e.g. https://api.groq.com/openai/v1. */
  baseURL?: string;
  /** Environment variable that holds the key. Default OPENAI_API_KEY. */
  apiKeyEnv?: string;
  /** Upper limit on output tokens, for providers whose models or free tiers allow less. */
  maxOutputTokens?: number;
  /** Which output-limit parameter the provider accepts. Default max_completion_tokens. */
  tokenParam?: "max_completion_tokens" | "max_tokens";
}

/**
 * Chat Completions, streamed, with the usage chunk at the end.
 * Works for OpenAI and for OpenAI-compatible providers (Groq, OpenRouter) through `baseURL`.
 */
export class OpenAIClient implements LlmClient {
  readonly provider: string;
  readonly model: string;
  readonly #opts: OpenAICompatibleOptions;
  #client: OpenAI | undefined;

  constructor(model: string, opts: OpenAICompatibleOptions = {}) {
    this.model = model;
    this.provider = opts.provider ?? "openai";
    this.#opts = opts;
  }

  #getClient(): OpenAI {
    if (!this.#client) {
      const keyEnv = this.#opts.apiKeyEnv ?? "OPENAI_API_KEY";
      const apiKey = process.env[keyEnv];
      if (!apiKey) throw new Error(`${keyEnv} is not set`);
      this.#client = new OpenAI({ apiKey, baseURL: this.#opts.baseURL, maxRetries: 0 });
    }
    return this.#client;
  }

  async complete(req: LlmRequest): Promise<LlmResult> {
    const client = this.#getClient();
    const maxTokens = Math.min(req.maxTokens, this.#opts.maxOutputTokens ?? Infinity);
    const tokenParam = this.#opts.tokenParam ?? "max_completion_tokens";
    const { value, retries } = await withRetry(async () => {
      const sw = new Stopwatch();
      const stream = await client.chat.completions.create({
        model: this.model,
        [tokenParam]: maxTokens,
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.prompt },
        ],
        stream: true,
        stream_options: { include_usage: true },
      });
      let text = "";
      let model = this.model;
      let finish: string | null = null;
      let usage: OpenAI.CompletionUsage | undefined;
      for await (const chunk of stream) {
        model = chunk.model || model;
        const delta = chunk.choices[0]?.delta?.content;
        if (delta) {
          sw.firstToken();
          text += delta;
        }
        finish = chunk.choices[0]?.finish_reason ?? finish;
        // Groq has reported streaming usage under x_groq.usage instead of usage.
        const u = chunk.usage ?? (chunk as { x_groq?: { usage?: OpenAI.CompletionUsage } }).x_groq?.usage;
        if (u) usage = u;
      }
      return { text, model, finish, usage, sw };
    });

    const { text, model, finish, usage: u, sw } = value;
    const usage = {
      inputTokens: u?.prompt_tokens ?? 0,
      outputTokens: u?.completion_tokens ?? 0,
      cachedInputTokens: u?.prompt_tokens_details?.cached_tokens ?? 0,
      cacheWriteTokens: 0,
    };
    return {
      text,
      metrics: {
        provider: this.provider,
        model,
        usage,
        ttftMs: sw.ttftMs,
        totalMs: sw.elapsed(),
        retries,
        // Priced by the requested model: OpenRouter reports free models without the ":free" suffix.
        costUsd: costUsd(this.provider, this.model, usage),
        stopReason: finish,
      },
    };
  }
}
