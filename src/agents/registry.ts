import type { SiteAgent } from "../core/types.ts";
import { AnthropicClient } from "../providers/anthropic.ts";
import { GeminiClient } from "../providers/gemini.ts";
import { MockClient } from "../providers/mock.ts";
import { OllamaClient } from "../providers/ollama.ts";
import { OpenAIClient } from "../providers/openai.ts";
import { CascadeAgent } from "./cascade.ts";
import { PlanThenBuildAgent } from "./plan-then-build.ts";
import { SinglePromptAgent } from "./single-prompt.ts";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** Every agent the harness knows. Add a new provider or approach here. */
export function allAgents(env = process.env): SiteAgent[] {
  const effort = (env.CLAUDE_EFFORT as Effort) || "medium";
  const opus = new AnthropicClient("claude-opus-5-5", effort);
  const sonnet = new AnthropicClient("claude-sonnet-5-5", effort);
  const haiku = new AnthropicClient("claude-haiku-5-5", effort);
  const openai = new OpenAIClient(env.OPENAI_MODEL || "gpt-5-mini");
  const gemini = new GeminiClient(env.GEMINI_MODEL || "gemini-2.5-flash");
  // Free hosted models through OpenAI-compatible APIs.
  // Groq's free tier allows about 8K tokens per minute on these models, so output is capped below that.
  const groqMax = Number(env.GROQ_MAX_TOKENS) || 6000;
  const groq = (model: string) =>
    new OpenAIClient(model, {
      provider: "groq",
      baseURL: "https://api.groq.com/openai/v1",
      apiKeyEnv: "GROQ_API_KEY",
      maxOutputTokens: groqMax,
    });
  const openrouter = (model: string) =>
    new OpenAIClient(model, {
      provider: "openrouter",
      baseURL: "https://openrouter.ai/api/v1",
      apiKeyEnv: "OPENROUTER_API_KEY",
      maxOutputTokens: Number(env.OPENROUTER_MAX_TOKENS) || 16000,
      tokenParam: "max_tokens",
    });
  const groqBig = groq(env.GROQ_MODEL || "openai/gpt-oss-120b");
  const orMain = openrouter(env.OPENROUTER_MODEL || "nvidia/nemotron-3-ultra-550b-a55b:free");
  const ollama = new OllamaClient(env.OLLAMA_MODEL || "llama3.1:8b");
  const mock = new MockClient();
  const opusAgent = new SinglePromptAgent("claude-opus", opus);
  const haikuAgent = new SinglePromptAgent("claude-haiku", haiku);
  const groqAgent = new SinglePromptAgent("groq", groqBig);
  const mockAgent = new SinglePromptAgent("mock", mock);
  const mockPlan = new PlanThenBuildAgent("mock-plan", mock);
  return [
    opusAgent,
    new PlanThenBuildAgent("claude-opus-plan", opus),
    new SinglePromptAgent("claude-sonnet", sonnet),
    haikuAgent,
    new SinglePromptAgent("openai", openai),
    new PlanThenBuildAgent("openai-plan", openai),
    new SinglePromptAgent("gemini", gemini),
    groqAgent,
    new PlanThenBuildAgent("groq-plan", groqBig),
    new SinglePromptAgent("groq-small", groq(env.GROQ_SMALL_MODEL || "openai/gpt-oss-20b")),
    new SinglePromptAgent("openrouter", orMain),
    new PlanThenBuildAgent("openrouter-plan", orMain),
    new SinglePromptAgent("openrouter-fast", openrouter(env.OPENROUTER_MODEL_2 || "nvidia/nemotron-3.5-lightning:free")),
    new SinglePromptAgent("ollama", ollama),
    mockAgent,
    mockPlan,
    // Cheap first, strong only when the cheap answer fails the production gate.
    new CascadeAgent("cascade-haiku-opus", haikuAgent, opusAgent),
    new CascadeAgent("cascade-groq-opus", groqAgent, opusAgent),
    new CascadeAgent("cascade-groq-haiku", groqAgent, haikuAgent),
    new CascadeAgent("cascade-mock", mockAgent, mockPlan),
  ];
}
