// Pick the AI provider: SCRAPER_PROVIDER=xai (default), groq or anthropic.
import { xaiLLM } from "./xai.js";
import { groqLLM } from "./groq.js";
import Anthropic from "@anthropic-ai/sdk";
import { anthropicLLM } from "./anthropic.js";

export const DEFAULT_MODELS = { xai: "grok-4.3", groq: "openai/gpt-oss-120b", anthropic: "claude-haiku-5-5" };

/** USD per million tokens, for the run summary. xAI: docs.grok.com/docs/models; Anthropic: Claude API pricing. Read 10 Dec 2026. */
export const PRICES = {
  "grok-4.3": { in: 1.25, out: 2.5 },
  "grok-4.20-0309-non-reasoning": { in: 1.25, out: 2.5 },
  "openai/gpt-oss-120b": { in: 0.15, out: 0.6 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5 },
};

export function estimateCostUsd(model, usage = {}) {
  const p = PRICES[model];
  if (!p) return null;
  return ((usage.input_tokens || 0) * p.in + (usage.output_tokens || 0) * p.out) / 1e6;
}

/** Only checks that the key variable is set; never reads it into logs. */
export function makeLLM({ env = process.env, model, fetchImpl, client } = {}) {
  const provider = (env.SCRAPER_PROVIDER || "xai").toLowerCase();
  if (!(provider in DEFAULT_MODELS)) throw new Error(`SCRAPER_PROVIDER must be "xai", "groq" or "anthropic", not "${provider}".`);
  const m = model || env.SCRAPER_MODEL || DEFAULT_MODELS[provider];
  if (provider === "xai") {
    if (!env.XAI_API_KEY) throw new Error("XAI_API_KEY is not set. Set it (see .env.example) or run with --dry-run.");
    return xaiLLM({ apiKey: env.XAI_API_KEY, model: m, ...(fetchImpl ? { fetchImpl } : {}) });
  }
  if (provider === "groq") {
    if (!env.GROQ_API_KEY) throw new Error("GROQ_API_KEY is not set. Set it (see .env.example) or run with --dry-run.");
    return groqLLM({ apiKey: env.GROQ_API_KEY, model: m, ...(fetchImpl ? { fetchImpl } : {}) });
  }
  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set. Set it (see .env.example) or run with --dry-run.");
  return anthropicLLM({ client: client ?? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }), model: m });
}
