import type { AgentOutput, Brief, LlmClient, SiteAgent, TextJob } from "../core/types.ts";
import { CHANGE_SYSTEM, SITE_SYSTEM, changePrompt, extractHtml, generatePrompt } from "./prompts.ts";

/** One call writes the whole page; one call applies a change. The baseline approach. */
export class SinglePromptAgent implements SiteAgent {
  readonly id: string;
  readonly description: string;
  readonly provider: string;
  readonly #llm: LlmClient;

  constructor(id: string, llm: LlmClient) {
    this.id = id;
    this.#llm = llm;
    this.provider = llm.provider;
    this.description = `Single prompt on ${llm.provider}/${llm.model}`;
  }

  async generateSite(brief: Brief): Promise<AgentOutput> {
    const r = await this.#llm.complete({ system: SITE_SYSTEM, prompt: generatePrompt(brief), maxTokens: 32000 });
    return { output: extractHtml(r.text), calls: [r.metrics] };
  }

  async applyChange(html: string, request: string): Promise<AgentOutput> {
    const r = await this.#llm.complete({ system: CHANGE_SYSTEM, prompt: changePrompt(html, request), maxTokens: 32000 });
    return { output: extractHtml(r.text), calls: [r.metrics] };
  }

  async runText(job: TextJob): Promise<AgentOutput> {
    const r = await this.#llm.complete({ system: job.system, prompt: job.prompt, maxTokens: job.maxTokens });
    return { output: job.extract(r.text), calls: [r.metrics] };
  }
}
