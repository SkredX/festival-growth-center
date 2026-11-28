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

export type ProviderId = "gemini" | "grok";

/** Never logs or returns key values - only whether they exist. */
export function aiConfigStatus() {
  return {
    gemini: Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY),
    grok: Boolean(process.env.XAI_API_KEY),
    defaultProvider: (process.env.AI_PROVIDER === "grok" ? "grok" : "gemini") as ProviderId,
    geminiModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",
    grokModel: process.env.GROK_MODEL || "grok-4",
  };
}
