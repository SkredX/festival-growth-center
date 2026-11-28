import { z } from "zod";

const serverSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(10),
});

export function supabaseConfig(): { url: string; key: string } | { error: string } {
  const r = serverSchema.safeParse(process.env);
  if (!r.success) {
    return { error: "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (see .env.example)." };
  }
  return { url: r.data.NEXT_PUBLIC_SUPABASE_URL, key: r.data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY };
}

export type ProviderId = "gemini" | "openrouter";

/** Never logs or returns key values - only whether they exist. */
export function aiConfigStatus() {
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || "";
  const openrouterKey = process.env.OPENROUTER_API_KEY || "";
  const openrouterBaseUrl = "https://openrouter.ai/api/v1";
  const parsedMaxTokens = Number.parseInt(process.env.OPENROUTER_MAX_TOKENS || "", 10);
  const openrouterMaxTokens = Number.isFinite(parsedMaxTokens) && parsedMaxTokens > 0 ? parsedMaxTokens : 4096;
  return {
    gemini: Boolean(geminiKey),
    openrouter: Boolean(openrouterKey),
    defaultProvider: (process.env.AI_PROVIDER === "gemini" ? "gemini" : "openrouter") as ProviderId,
    geminiModel: process.env.GEMINI_MODEL || "gemini-4-hydrogen",
    openrouterModel: process.env.OPENROUTER_MODEL || "anthropic/claude-sonnet-4.6",
    openrouterBaseUrl,
    openrouterMaxTokens,
    openrouterSiteUrl: process.env.OPENROUTER_SITE_URL || "",
    openrouterSiteName: process.env.OPENROUTER_SITE_NAME || "Festival OS",
  };
}
