import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { loadDataset } from "@/lib/data";
import { supabaseConfig } from "@/lib/env";
import type { Dataset, Filters, SourceType } from "@/types";

/** One dataset load per request, shared by layout and page. Never throws: returns a displayable error. */
export const getDataset = cache(async (): Promise<{ ds: Dataset; error?: undefined } | { ds?: undefined; error: string }> => {
  const cfg = supabaseConfig();
  if ("error" in cfg) return { error: cfg.error };
  try { return { ds: await loadDataset(await createClient()) }; }
  catch (e) { return { error: `${e instanceof Error ? e.message : "Failed to load data"}. Have the SQL migrations in supabase/migrations been applied?` }; }
});

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
export function filtersFrom(sp: SP): Filters & { q?: string } {
  return { from: one(sp.from), to: one(sp.to), campaignId: one(sp.campaign), channel: one(sp.channel), segment: one(sp.segment),
    sourceType: one(sp.source) as SourceType | undefined, q: one(sp.q) };
}
