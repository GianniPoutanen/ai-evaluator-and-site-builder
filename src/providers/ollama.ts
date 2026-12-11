import type { LlmClient, LlmRequest, LlmResult } from "../core/types.ts";
import { Stopwatch, withRetry } from "./retry.ts";

/** A local model through Ollama's /api/chat (NDJSON stream). Cost is 0; time is your hardware. */
export class OllamaClient implements LlmClient {
  readonly provider = "ollama";
  readonly model: string;
  readonly #host: string;

  constructor(model: string, host = process.env.OLLAMA_HOST ?? "http://localhost:11434") {
    this.model = model;
    this.#host = host.replace(/\/$/, "");
  }

  async complete(req: LlmRequest): Promise<LlmResult> {
    const { value, retries } = await withRetry(async () => {
      const sw = new Stopwatch();
      const res = await fetch(`${this.#host}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: this.model,
          stream: true,
          options: { num_predict: req.maxTokens },
          messages: [
            { role: "system", content: req.system },
            { role: "user", content: req.prompt },
          ],
        }),
      });
      if (!res.ok || !res.body) {
        throw Object.assign(new Error(`Ollama ${res.status}: ${await res.text()}`), { status: res.status });
      }
      let text = "";
      let buf = "";
      let last: Record<string, any> = {};
      const decoder = new TextDecoder();
      for await (const bytes of res.body) {
        buf += decoder.decode(bytes, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const obj = JSON.parse(line);
          if (obj.message?.content) {
            sw.firstToken();
            text += obj.message.content;
          }
          if (obj.done) last = obj;
        }
      }
      return { text, last, sw };
    });

    const { text, last, sw } = value;
    const usage = {
      inputTokens: last.prompt_eval_count ?? 0,
      outputTokens: last.eval_count ?? 0,
      cachedInputTokens: 0,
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
        costUsd: 0,
        stopReason: last.done_reason ?? null,
      },
    };
  }
}
