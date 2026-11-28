import Chat from "@/components/chat";
import { PageHeader } from "@/components/ui";
import { aiConfigStatus } from "@/lib/env";
import { getDataset } from "@/lib/page-data";

export default async function Analyst() {
  const c = aiConfigStatus(); const r = await getDataset();
  const provider = r.ds?.settings.ai_provider ?? c.defaultProvider;
  const ready = provider === "grok" ? c.grok : c.gemini;
  const note = `${provider === "grok" ? "Grok" : "Gemini"} is selected but its API key is not configured on the server. Set ${provider === "grok" ? "XAI_API_KEY" : "GOOGLE_GENERATIVE_AI_API_KEY"} (see README), or switch provider in Settings.`;
  return (
    <>
      <PageHeader title="AI Growth Analyst" subtitle={`Provider: ${provider === "grok" ? `Grok (${c.grokModel})` : `Gemini (${c.geminiModel})`} · answers use deterministic analytics tools; writes require your confirmation`} />
      <Chat providerReady={ready} providerNote={note} />
    </>
  );
}
