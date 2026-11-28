import type { SupabaseClient } from "@supabase/supabase-js";
import { toCheckins, toEngagements, toHistory, toMarketing, toPeople, toRegistrations, type Row } from "@/lib/analytics/normalize";
import type { AppCampaign, Dataset, Settings, Task, TargetVersion, TeamMember } from "@/types";

export const DEFAULT_SETTINGS: Settings = {
  event_name: "CampusFest",
  reporting_from: null, reporting_to: null, ai_provider: null,
  thresholds: { budget_alert_pct: 0.9, cac_alert_inr: null, cac_relative_multiple: 1.5, min_attendance_conversion: null, total_budget_limit: null },
};

async function all(sb: SupabaseClient, table: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select("row_data").order("row_number").range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data ?? []).map((d: any) => d.row_data as Row));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

async function app<T>(sb: SupabaseClient, table: string, order = "created_at"): Promise<T[]> {
  const { data, error } = await sb.from(table).select("*").order(order);
  if (error) throw new Error(`${table}: ${error.message}`);
  return (data ?? []) as T[];
}

export async function loadDataset(sb: SupabaseClient): Promise<Dataset> {
  const [people, eng, regs, hist, chk, mkt, campaigns, targets, tasks, team, settingsRows] = await Promise.all([
    all(sb, "source_people"), all(sb, "source_engagements"), all(sb, "source_registrations"),
    all(sb, "source_registration_history"), all(sb, "source_checkins"), all(sb, "source_daily_marketing"),
    app<AppCampaign>(sb, "campaigns"), app<TargetVersion>(sb, "targets", "effective_from"),
    app<Task>(sb, "tasks"), app<TeamMember>(sb, "team_members", "name"),
    app<{ key: string; value: any }>(sb, "app_settings", "key"),
  ]);
  const stored = Object.fromEntries(settingsRows.map((s) => [s.key, s.value]));
  const settings: Settings = {
    ...DEFAULT_SETTINGS, ...(stored.general ?? {}),
    thresholds: { ...DEFAULT_SETTINGS.thresholds, ...(stored.thresholds ?? {}) },
  };
  return {
    people: toPeople(people), engagements: toEngagements(eng), registrations: toRegistrations(regs), history: toHistory(hist),
    checkins: toCheckins(chk), marketing: toMarketing(mkt),
    campaigns: campaigns.map((c) => ({ ...c, budget: Number(c.budget) })),
    targets: targets.map((t) => ({ ...t, value: Number(t.value) })),
    tasks, teamMembers: team, settings,
    hasHistoricalData: people.length + regs.length + chk.length > 0,
  };
}
