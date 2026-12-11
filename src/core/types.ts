/** Token counts for one model call. `inputTokens` is ALL input, cached included. */
export interface Usage {
  inputTokens: number;
  outputTokens: number;
  /** Input tokens served from the provider's prompt cache (a subset of inputTokens). */
  cachedInputTokens: number;
  /** Input tokens written to the cache on this call (Anthropic only; a subset of inputTokens). */
  cacheWriteTokens: number;
}

/** What one model call cost in time, tokens and money. */
export interface CallMetrics {
  provider: string;
  /** The model that actually answered (can differ from the one requested, e.g. after a fallback). */
  model: string;
  usage: Usage;
  /** Time from sending the request to the first text token. null if no text arrived. */
  ttftMs: number | null;
  totalMs: number;
  retries: number;
  /** null when the model has no entry in the price table. */
  costUsd: number | null;
  stopReason: string | null;
}

export interface LlmRequest {
  system: string;
  prompt: string;
  maxTokens: number;
}

export interface LlmResult {
  text: string;
  metrics: CallMetrics;
}

/** One provider + model. Agents are built on top of these. */
export interface LlmClient {
  readonly provider: string;
  readonly model: string;
  complete(req: LlmRequest): Promise<LlmResult>;
}

/** A made-up business to build a site for. */
export interface Brief {
  id: string;
  businessName: string;
  kind: string;
  phone: string;
  address: string;
  hours: string;
  description: string;
  services: string[];
}

export type Difficulty = "easy" | "medium" | "hard";

/** A change request applied to a fixed base site. */
export interface ChangeTask {
  id: string;
  /** easy: swap text. medium: add or reword content in the existing structure. hard: new structure, CSS or whole-page work. */
  level: Difficulty;
  /** File name in fixtures/. */
  baseSite: string;
  request: string;
  expect: {
    /** Text that must appear after the change (case-insensitive). */
    contains?: string[];
    /** Text that must be gone after the change (case-insensitive). */
    notContains?: string[];
    /** At least one of these must appear (case-insensitive), for changes with several valid forms. */
    containsAny?: string[];
    /** Text that must appear at least this many times (case-insensitive), e.g. { "<section": 5 }. */
    countAtLeast?: Record<string, number>;
  };
}

export interface AgentOutput {
  /** The answer: an HTML page for website tasks, SQL for database tasks. */
  output: string;
  /** Every model call the agent made for this task. */
  calls: CallMetrics[];
  /** Cascade agents only: true when the cheap model's answer failed the gate and the strong model was used. */
  escalated?: boolean;
}

/**
 * A task for any test suite other than websites: one prompt in, one text answer out.
 * The suite supplies the prompts, how to pull the answer out of the reply, and the production gate
 * a cascade uses to decide whether the cheap model's answer is good enough.
 */
export interface TextJob {
  system: string;
  prompt: string;
  maxTokens: number;
  extract(reply: string): string;
  /** Checks that work without knowing the right answer (e.g. "the SQL runs"). Never the hidden test checks. */
  gate(output: string): boolean;
}

/** The shared interface every agent implements. An "agent" is an approach on a model. */
export interface SiteAgent {
  readonly id: string;
  readonly description: string;
  /** Provider whose credentials the agent needs, for the default agent selection. */
  readonly provider: string;
  generateSite(brief: Brief): Promise<AgentOutput>;
  applyChange(html: string, request: string): Promise<AgentOutput>;
  /** Any non-website task. Approaches that are specific to websites (plan-then-build) answer with one prompt here. */
  runText(job: TextJob): Promise<AgentOutput>;
}
