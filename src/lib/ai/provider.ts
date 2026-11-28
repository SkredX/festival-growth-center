import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createXai } from "@ai-sdk/xai";
import type { LanguageModel } from "ai";
import { aiConfigStatus, type ProviderId } from "@/lib/env";

export class AiConfigError extends Error {}

/** Provider chosen in Settings (if any) else AI_PROVIDER env. Keys/models come only from server env. */
export function getModel(preferred: ProviderId | null): { model: LanguageModel; provider: ProviderId; modelId: string } {
  const cfg = aiConfigStatus();
  const provider = preferred ?? cfg.defaultProvider;
  if (provider === "grok") {
    if (!cfg.grok) throw new AiConfigError("Grok is selected but XAI_API_KEY is not set on the server.");
    return { model: createXai({ apiKey: process.env.XAI_API_KEY })(cfg.grokModel), provider, modelId: cfg.grokModel };
  }
  if (!cfg.gemini) throw new AiConfigError("Gemini is selected but GOOGLE_GENERATIVE_AI_API_KEY is not set on the server.");
  return { model: createGoogleGenerativeAI({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY })(cfg.geminiModel), provider, modelId: cfg.geminiModel };
}
