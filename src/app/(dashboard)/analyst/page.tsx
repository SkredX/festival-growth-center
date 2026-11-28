import Chat from "@/components/chat";
import { PageHeader } from "@/components/ui";
import { formatProviderLabel } from "@/lib/ai/provider";
import { aiConfigStatus } from "@/lib/env";
import { getDataset } from "@/lib/page-data";

export default async function Analyst() {
  const c = aiConfigStatus(); const r = await getDataset();
  const provider = r.ds?.settings.ai_provider ?? c.defaultProvider;
  const ready = c.gemini || c.openrouter;
  const note = "Neither GEMINI_API_KEY nor OPENROUTER_API_KEY is configured on the server. Set GEMINI_API_KEY (primary) and OPENROUTER_API_KEY (automatic fallback) in your environment.";
  const defaultIndicator = provider === "openrouter"
    ? { provider: "openrouter" as const, modelId: c.openrouterModel, fallback: false, label: formatProviderLabel("openrouter", c.openrouterModel, false) }
    : { provider: "gemini" as const, modelId: c.geminiModel, fallback: false, label: formatProviderLabel("gemini", c.geminiModel, false) };
  return (
    <>
      <PageHeader title="AI Growth Analyst" subtitle={`Primary: Gemini (${c.geminiModel}) · Fallback: OpenRouter (${c.openrouterModel}) · answers use deterministic analytics tools; writes require your confirmation`} />
      <Chat providerReady={ready} providerNote={note} defaultIndicator={defaultIndicator} />
    </>
  );
}
