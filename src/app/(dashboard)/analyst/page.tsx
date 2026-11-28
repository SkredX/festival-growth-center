import Chat from "@/components/chat";
import { PageHeader } from "@/components/ui";
import { formatProviderLabel } from "@/lib/ai/provider";
import { aiConfigStatus } from "@/lib/env";
import { getDataset } from "@/lib/page-data";

export default async function Analyst() {
  const c = aiConfigStatus(); const r = await getDataset();
  const provider = r.ds?.settings.ai_provider ?? c.defaultProvider;
  const ready = c.gemini || c.openrouter;
  const note = "Neither OPENROUTER_API_KEY nor GEMINI_API_KEY is configured on the server. Set OPENROUTER_API_KEY (primary) and GEMINI_API_KEY (automatic fallback) in your environment.";
  const defaultIndicator = provider === "gemini"
    ? { provider: "gemini" as const, modelId: c.geminiModel, fallback: false, label: formatProviderLabel("gemini", c.geminiModel, false) }
    : { provider: "openrouter" as const, modelId: c.openrouterModel, fallback: false, label: formatProviderLabel("openrouter", c.openrouterModel, false) };
  return (
    <>
      <PageHeader title="AI Growth Analyst" subtitle={`Primary: OpenRouter (${c.openrouterModel}) · Fallback: Gemini (${c.geminiModel}) · answers use deterministic analytics tools; writes require your confirmation`} />
      <Chat providerReady={ready} providerNote={note} defaultIndicator={defaultIndicator} />
    </>
  );
}
