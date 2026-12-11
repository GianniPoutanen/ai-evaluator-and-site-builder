import { GoogleGenAI, type GenerateContentResponseUsageMetadata } from "@google/genai";
import { costUsd } from "../core/pricing.ts";
import type { LlmClient, LlmRequest, LlmResult } from "../core/types.ts";
import { Stopwatch, withRetry } from "./retry.ts";

/** Gemini through the Google Gen AI SDK, streamed. Needs GEMINI_API_KEY. */
export class GeminiClient implements LlmClient {
  readonly provider = "gemini";
  readonly model: string;
  #client: GoogleGenAI | undefined;

  constructor(model: string) {
    this.model = model;
  }

  async complete(req: LlmRequest): Promise<LlmResult> {
    this.#client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const client = this.#client;
    const { value, retries } = await withRetry(async () => {
      const sw = new Stopwatch();
      const stream = await client.models.generateContentStream({
        model: this.model,
        contents: req.prompt,
        config: { systemInstruction: req.system, maxOutputTokens: req.maxTokens },
      });
      let text = "";
      let finish: string | null = null;
      let usage: GenerateContentResponseUsageMetadata | undefined;
      for await (const chunk of stream) {
        const t = chunk.text;
        if (t) {
          sw.firstToken();
          text += t;
        }
        finish = chunk.candidates?.[0]?.finishReason ?? finish;
        if (chunk.usageMetadata) usage = chunk.usageMetadata;
      }
      return { text, finish, usage, sw };
    });

    const { text, finish, usage: u, sw } = value;
    const usage = {
      inputTokens: u?.promptTokenCount ?? 0,
      // Thinking tokens are billed as output.
      outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
      cachedInputTokens: u?.cachedContentTokenCount ?? 0,
      cacheWriteTokens: 0,
    };
    return {
      text,
      metrics: {
        provider: this.provider,
        model: this.model,
        usage,
        ttftMs: sw.ttftMs,
        totalMs: sw.elapsed(),
        retries,
        costUsd: costUsd(this.provider, this.model, usage),
        stopReason: finish,
      },
    };
  }
}
