import type { AgentOutput, Brief, CallMetrics, LlmClient, SiteAgent, TextJob } from "../core/types.ts";
import { SinglePromptAgent } from "./single-prompt.ts";
import { briefText } from "./prompts.ts";

interface Plan {
  title: string;
  css: string;
  sections: { id: string; brief: string }[];
}

const PLAN_SYSTEM = `You plan one-page websites for small local businesses. Reply with JSON only, no code fence.`;

const SECTION_SYSTEM = `You write one section of a small-business website. Reply with a single <section> element only, no commentary.
Use the class names from the shared stylesheet you are given. Use business details exactly as given and invent nothing else.`;

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

function parsePlan(text: string): Plan {
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  const plan = JSON.parse(json) as Plan;
  if (!Array.isArray(plan.sections) || plan.sections.length === 0) throw new Error("Plan has no sections");
  return plan;
}

/**
 * Call 1 plans the page (sections + one shared stylesheet). Calls 2..n write the sections in parallel.
 * Code assembles the page. Changes reuse the single-prompt path: planning does not help a small edit.
 */
export class PlanThenBuildAgent implements SiteAgent {
  readonly id: string;
  readonly description: string;
  readonly provider: string;
  readonly #llm: LlmClient;
  readonly #changer: SinglePromptAgent;

  constructor(id: string, llm: LlmClient) {
    this.id = id;
    this.#llm = llm;
    this.provider = llm.provider;
    this.description = `Plan, then sections in parallel, on ${llm.provider}/${llm.model}`;
    this.#changer = new SinglePromptAgent(id, llm);
  }

  async generateSite(brief: Brief): Promise<AgentOutput> {
    const details = briefText(brief);
    const planRes = await this.#llm.complete({
      system: PLAN_SYSTEM,
      maxTokens: 8000,
      prompt:
        `Plan a one-page website for this business. Return JSON: ` +
        `{"title": string, "css": string (one complete stylesheet for the whole page), ` +
        `"sections": [{"id": string, "brief": string (what the section contains)}]}. ` +
        `Use 4 to 6 sections and include a contact section with phone and address.\n\n${details}`,
    });
    const plan = parsePlan(planRes.text);

    const sectionResults = await Promise.all(
      plan.sections.map((s) =>
        this.#llm.complete({
          system: SECTION_SYSTEM,
          maxTokens: 8000,
          prompt:
            `Write only the <section id="${s.id}"> element.\nWhat it contains: ${s.brief}\n\n` +
            `Shared stylesheet:\n${plan.css}\n\nBusiness details:\n${details}`,
        }),
      ),
    );

    const body = sectionResults
      .map((r) => r.text.match(/<section[\s\S]*<\/section>/i)?.[0] ?? r.text.trim())
      .join("\n");
    const html =
      `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n` +
      `<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
      `<title>${escapeHtml(plan.title || brief.businessName)}</title>\n<style>\n${plan.css}\n</style>\n</head>\n` +
      `<body>\n${body}\n</body>\n</html>`;
    const calls: CallMetrics[] = [planRes.metrics, ...sectionResults.map((r) => r.metrics)];
    return { output: html, calls };
  }

  applyChange(html: string, request: string): Promise<AgentOutput> {
    return this.#changer.applyChange(html, request);
  }

  /** Planning in sections is a website idea: other tasks get the single prompt. */
  runText(job: TextJob): Promise<AgentOutput> {
    return this.#changer.runText(job);
  }
}

