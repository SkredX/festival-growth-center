/**
 * Idempotent import: processed CSVs -> source_* tables (verbatim JSONB rows), then seeds app campaigns/targets.
 * Re-running upserts on (row_number): no duplicates. Uses the SERVICE ROLE key - local/CI use only.
 * Usage: npm run data:import   (reads .env.local)
 */
import fs from "fs";
import { createClient } from "@supabase/supabase-js";
import { FILES, readProcessed } from "./_csv";
import { sourceCampaignToApp, toTargets } from "../src/lib/analytics/normalize";

function loadEnvLocal() {
  if (!fs.existsSync(".env.local")) return;
  for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
  }
}
loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL; const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local."); process.exit(1); }
const present = FILES.filter((f) => readProcessed(f));
if (!present.length) { console.error("No processed CSVs in data/processed. Place the workbook at data/source/ and run `npm run data:parse`. Nothing was imported."); process.exit(1); }

const sb = createClient(url, key, { auth: { persistSession: false } });
const TABLE: Record<string, string> = {
  event: "source_event", targets: "source_targets", campaigns: "source_campaigns", daily_marketing: "source_daily_marketing",
  people: "source_people", engagements: "source_engagements", registrations: "source_registrations",
  registration_history: "source_registration_history", checkins: "source_checkins",
};

async function main() {
  const counts: Record<string, number> = {};
  for (const name of present) {
    const rows = readProcessed(name)!;
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500).map((r, j) => ({ row_number: i + j + 1, row_data: r, source_label: "historical_actual" }));
      const { error } = await sb.from(TABLE[name]).upsert(chunk, { onConflict: "row_number" });
      if (error) throw new Error(`${TABLE[name]}: ${error.message}`);
    }
    counts[name] = rows.length; console.log(`${TABLE[name]}: ${rows.length} rows`);
  }

  // Seed application campaigns from historical campaigns (linked by source_campaign_id; safe to re-run).
  const camps = (readProcessed("campaigns") ?? []).map(sourceCampaignToApp).filter(Boolean) as NonNullable<ReturnType<typeof sourceCampaignToApp>>[];
  if (camps.length) {
    const { data: existing } = await sb.from("campaigns").select("source_campaign_id").not("source_campaign_id", "is", null);
    const have = new Set((existing ?? []).map((c: any) => c.source_campaign_id));
    const fresh = camps.filter((c) => !have.has(c.source_campaign_id));
    if (fresh.length) { const { error } = await sb.from("campaigns").insert(fresh); if (error) throw new Error(`campaigns: ${error.message}`); }
    console.log(`app campaigns: ${fresh.length} created, ${camps.length - fresh.length} already present`);
  }
  // Seed effective-dated targets (skip versions already present).
  const tg = toTargets(readProcessed("targets") ?? []);
  if (tg.length) {
    const { data: ex } = await sb.from("targets").select("metric,effective_from,value").eq("source_type", "historical_actual");
    const have = new Set((ex ?? []).map((t: any) => `${t.metric}|${t.effective_from}|${Number(t.value)}`));
    const fresh = tg.filter((t) => !have.has(`${t.metric}|${t.effective_from}|${t.value}`));
    if (fresh.length) { const { error } = await sb.from("targets").insert(fresh); if (error) throw new Error(`targets: ${error.message}`); }
    console.log(`targets: ${fresh.length} versions created`);
  } else console.log("targets: no recognisable metric/value/effective-date columns - add targets in Settings or adjust src/config/columns.ts");

  await sb.from("import_runs").insert({ finished_at: new Date().toISOString(), file_name: "Attendee Dataset.xlsx", table_counts: counts });
  console.log("Import complete.");
}
main().catch((e) => { console.error(e.message); process.exit(1); });
