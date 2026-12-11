import { costUsd } from "../core/pricing.ts";
import type { LlmClient, LlmRequest, LlmResult } from "../core/types.ts";

/**
 * A fake model for testing the pipeline without keys or spend. It does not write real sites:
 * for a generate prompt it fills a template from the brief, for a change it returns the page unchanged.
 */
export class MockClient implements LlmClient {
  readonly provider = "mock";
  readonly model = "mock";

  async complete(req: LlmRequest): Promise<LlmResult> {
    const start = performance.now();
    const ttft = 40 + Math.random() * 60;
    await new Promise((r) => setTimeout(r, ttft + 50 + Math.random() * 100));
    const existing = req.prompt.match(/<!DOCTYPE html>[\s\S]*<\/html>/i)?.[0];
    const field = (k: string) => req.prompt.match(new RegExp(`^${k}: (.*)$`, "m"))?.[1] ?? "";
    let text: string;
    if (req.system.includes("SQLite")) {
      // A fixed answer that fits the contact-list task only, so other database tasks show failures.
      text =
        "CREATE TABLE contacts (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE);\n" +
        "-- name: add_contact\nINSERT INTO contacts (name, email) VALUES (:name, :email) RETURNING id;\n" +
        "-- name: contact_by_email\nSELECT name FROM contacts WHERE email = :email;";
    } else if (req.prompt.includes("Return JSON")) {
      text = JSON.stringify({
        title: field("Business name"),
        css: "body{font-family:sans-serif;margin:0}section{padding:2rem}",
        sections: [{ id: "hero", brief: "Hero" }, { id: "contact", brief: "Contact" }],
      });
    } else if (req.prompt.includes("Write only the <section")) {
      const id = req.prompt.match(/id="([^"]+)"/)?.[1] ?? "s";
      text = `<section id="${id}"><p>${field("Business name")} ${field("Phone")} ${field("Address")}</p></section>`;
    } else {
      text =
        existing ??
        `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${field("Business name")}</title></head>` +
          `<body><h1>${field("Business name")}</h1><p>${field("Phone")}</p><p>${field("Address")}</p></body></html>`;
    }
    const usage = {
      inputTokens: Math.ceil((req.system.length + req.prompt.length) / 4),
      outputTokens: Math.ceil(text.length / 4),
      cachedInputTokens: 0,
      cacheWriteTokens: 0,
    };
    return {
      text,
      metrics: {
        provider: this.provider,
        model: this.model,
        usage,
        ttftMs: ttft,
        totalMs: performance.now() - start,
        retries: 0,
        costUsd: costUsd(this.provider, this.model, usage),
        stopReason: "end_turn",
      },
    };
  }
}
