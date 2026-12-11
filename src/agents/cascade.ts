import type { AgentOutput, Brief, CallMetrics, SiteAgent, TextJob } from "../core/types.ts";
import { gateChange, gateGenerated } from "../eval/checks.ts";

/**
 * Cheap model first; the strong model only when the cheap answer fails a gate.
 *
 * The gate uses only checks that also work in production, where no expected answer exists:
 * a complete page, the brief's name, phone and address present, something actually changed (for
 * edits) and no invented facts. It never sees the eval's expectations, so the numbers are honest:
 * a wrong-but-plausible cheap answer gets through here exactly as it would for a real customer.
 */
export class CascadeAgent implements SiteAgent {
  readonly id: string;
  readonly description: string;
  readonly provider: string;
  readonly #cheap: SiteAgent;
  readonly #strong: SiteAgent;

  constructor(id: string, cheap: SiteAgent, strong: SiteAgent) {
    this.id = id;
    this.#cheap = cheap;
    this.#strong = strong;
    this.provider = cheap.provider;
    this.description = `Cascade: ${cheap.id}, escalating to ${strong.id} when the gate fails`;
  }

  async #run(
    cheapCall: () => Promise<AgentOutput>,
    strongCall: () => Promise<AgentOutput>,
    gate: (html: string) => boolean,
  ): Promise<AgentOutput> {
    let cheapCalls: CallMetrics[] = [];
    try {
      const first = await cheapCall();
      if (gate(first.output)) return { ...first, escalated: false };
      cheapCalls = first.calls;
    } catch {
      // The cheap model errored (rate limit, outage): escalate. Its partial usage is unknown.
    }
    const second = await strongCall();
    return { output: second.output, calls: [...cheapCalls, ...second.calls], escalated: true };
  }

  generateSite(brief: Brief): Promise<AgentOutput> {
    return this.#run(
      () => this.#cheap.generateSite(brief),
      () => this.#strong.generateSite(brief),
      (html) => gateGenerated(brief, html),
    );
  }

  applyChange(html: string, request: string): Promise<AgentOutput> {
    return this.#run(
      () => this.#cheap.applyChange(html, request),
      () => this.#strong.applyChange(html, request),
      (out) => gateChange(html, request, out),
    );
  }

  runText(job: TextJob): Promise<AgentOutput> {
    return this.#run(
      () => this.#cheap.runText(job),
      () => this.#strong.runText(job),
      (out) => job.gate(out),
    );
  }
}
