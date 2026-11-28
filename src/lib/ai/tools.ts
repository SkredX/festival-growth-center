import { tool } from "ai";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadDataset } from "@/lib/data";
import { budgetStatus, compareCampaigns, computeAudience, computeOverview, forecastRegistrations, funnelTransitions, largestDropoff, simulateBudgetChange, type Overview } from "@/lib/analytics/engine";
import type { Dataset, Filters } from "@/types";
import { CAMPAIGN_STATUS, PRIORITY } from "@/lib/validations";

const filterSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Start date YYYY-MM-DD"),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Reporting date YYYY-MM-DD (status and targets are evaluated as of this date)"),
  channel: z.string().optional(), segment: z.string().optional(),
  campaign: z.string().optional().describe("Campaign name or id"),
}).describe("All optional; omit for the full default reporting period");

export function buildTools(sb: SupabaseClient) {
  let cache: Dataset | null = null;
  const ds = async () => (cache ??= await loadDataset(sb));

  const resolve = (d: Dataset, ref?: string) => {
    if (!ref) return { match: null as null | Dataset["campaigns"][number], ambiguous: [] as string[] };
    const q = ref.trim().toLowerCase();
    const exact = d.campaigns.filter((c) => c.id === ref || c.name.toLowerCase() === q);
    const hits = exact.length ? exact : d.campaigns.filter((c) => c.name.toLowerCase().includes(q) || (c.channel ?? "").toLowerCase() === q);
    return { match: hits.length === 1 ? hits[0] : null, ambiguous: hits.length > 1 ? hits.map((h) => h.name) : [] };
  };
  const toFilters = (d: Dataset, a: z.infer<typeof filterSchema> | undefined): { f: Filters; error?: string } => {
    const f: Filters = { from: a?.from, to: a?.to, channel: a?.channel, segment: a?.segment };
    if (a?.campaign) {
      const r = resolve(d, a.campaign);
      if (!r.match) return { f, error: r.ambiguous.length ? `Ambiguous campaign "${a.campaign}": ${r.ambiguous.join(", ")}` : `No campaign matches "${a.campaign}"` };
      f.campaignId = r.match.id;
    }
    return { f };
  };
  const basis = (o: Overview, d: Dataset) => ({
    asOf: o.asOf, from: o.from, historicalDataImported: d.hasHistoricalData,
    provenance: "Campaigns tagged historical_actual have workbook-derived actuals; planning_assumption/user_created/simulated_scenario campaigns have no actuals.",
  });
  const run = async (a: z.infer<typeof filterSchema> | undefined, fn: (o: Overview, d: Dataset) => unknown) => {
    const d = await ds(); const { f, error } = toFilters(d, a); if (error) return { error };
    const o = computeOverview(d, f); return { dataBasis: basis(o, d), ...(fn(o, d) as object) };
  };

  return {
    get_overview_metrics: tool({
      description: "Headline KPIs: identified external people, registrations, confirmed, verified attendees, conversions, spend, cost per verified attendee, target achievement, remaining budget, alerts.",
      inputSchema: z.object({ filters: filterSchema.optional() }),
      execute: ({ filters }) => run(filters, (o) => ({ kpis: o.kpis, alerts: o.alerts, excludedLedgerRows: o.excludedLedger, reachNote: o.reachNote })),
    }),
    get_campaign_performance: tool({
      description: "Per-campaign budget, spend, registrations, confirmed, verified attendees, CAC, utilisation, target achievement. Use to rank campaigns (best, lowest CAC, highest CAC, most verified).",
      inputSchema: z.object({ filters: filterSchema.optional() }),
      execute: ({ filters }) => run(filters, (o) => ({ campaigns: o.campaigns })),
    }),
    compare_campaigns: tool({
      description: "Side-by-side comparison of two or more campaigns by name or id.",
      inputSchema: z.object({ campaigns: z.array(z.string()).min(2).max(6), filters: filterSchema.optional() }),
      execute: async ({ campaigns, filters }) => {
        const d = await ds(); const { f } = toFilters(d, { ...filters, campaign: undefined });
        const refs = campaigns.map((c) => ({ c, r: resolve(d, c) })); const bad = refs.filter((x) => !x.r.match);
        if (bad.length) return { error: bad.map((b) => b.r.ambiguous.length ? `Ambiguous "${b.c}": ${b.r.ambiguous.join(", ")}` : `No campaign matches "${b.c}"`).join("; ") };
        const o = computeOverview(d, f);
        return { dataBasis: basis(o, d), comparison: compareCampaigns(o, refs.map((x) => x.r.match!.id)) };
      },
    }),
    get_funnel_metrics: tool({
      description: "Growth funnel stages with units and adjacent conversions, plus the largest drop-off among comparable stages. Stages mix events, people and registrations; non-comparable ratios are flagged.",
      inputSchema: z.object({ filters: filterSchema.optional() }),
      execute: ({ filters }) => run(filters, (o) => ({ funnel: o.funnel, transitions: funnelTransitions(o.funnel), largestComparableDropoff: largestDropoff(o.funnel) })),
    }),
    get_budget_status: tool({
      description: "Total budget, spend (net of credits, excluding draft quotes/duplicates), remaining budget, utilisation overall and per campaign. Can also simulate a budget change for one campaign (simulated_scenario).",
      inputSchema: z.object({ filters: filterSchema.optional(),
        simulate: z.object({ campaign: z.string(), budget_change_inr: z.number().describe("Negative to reduce, positive to increase") }).optional() }),
      execute: async ({ filters, simulate }) => {
        const d = await ds(); const { f, error } = toFilters(d, filters); if (error) return { error };
        const o = computeOverview(d, f);
        const out: Record<string, unknown> = { dataBasis: basis(o, d), budget: budgetStatus(o) };
        if (simulate) {
          const r = resolve(d, simulate.campaign);
          if (!r.match) return { error: r.ambiguous.length ? `Ambiguous campaign: ${r.ambiguous.join(", ")}` : `No campaign matches "${simulate.campaign}"` };
          const perf = computeOverview(d, { ...f, campaignId: r.match.id }).campaigns.find((c) => c.id === r.match!.id)!;
          out.scenario = simulateBudgetChange(perf, simulate.budget_change_inr);
        }
        return out;
      },
    }),
    get_attendance_trend: tool({
      description: "Daily registration and verified-attendance trend, with a registration run-rate projection when at least 14 days of data exist.",
      inputSchema: z.object({ filters: filterSchema.optional(), forecast_days_ahead: z.number().int().min(1).max(60).optional() }),
      execute: ({ filters, forecast_days_ahead }) => run(filters, (o) => ({ trend: o.trends.slice(-60), points: o.trends.length, forecast: forecast_days_ahead ? forecastRegistrations(o.trends, forecast_days_ahead) : undefined })),
    }),
    get_registration_status: tool({
      description: "Registration status distribution using the LATEST status per registration at the reporting date, plus audience mix. No personal data.",
      inputSchema: z.object({ filters: filterSchema.optional() }),
      execute: async ({ filters }) => {
        const d = await ds(); const { f, error } = toFilters(d, filters); if (error) return { error };
        const a = computeAudience(d, f);
        return { asOf: a.asOf, statusDistribution: a.statusDistribution, peopleByType: a.peopleByType, campaignContribution: a.campaignContribution, acquisitionSources: a.acquisitionSources };
      },
    }),
    get_task_status: tool({
      description: "Execution tasks: counts by status, overdue tasks, optionally for one campaign or owner.",
      inputSchema: z.object({ campaign: z.string().optional(), owner: z.string().optional() }),
      execute: async ({ campaign, owner }) => {
        const d = await ds(); const cm = campaign ? resolve(d, campaign).match : null;
        if (campaign && !cm) return { error: `No unique campaign matches "${campaign}"` };
        const today = new Date().toISOString().slice(0, 10);
        const tasks = d.tasks.filter((t) => (!cm || t.campaign_id === cm.id) && (!owner || (t.owner ?? "").toLowerCase().includes(owner.toLowerCase())));
        const byStatus: Record<string, number> = {}; tasks.forEach((t) => (byStatus[t.status] = (byStatus[t.status] ?? 0) + 1));
        return { total: tasks.length, byStatus, overdue: tasks.filter((t) => t.due_date && t.due_date < today && !["completed", "archived"].includes(t.status)).map((t) => ({ title: t.title, owner: t.owner, due: t.due_date, priority: t.priority })) };
      },
    }),
    get_campaign_details: tool({
      description: "Full details of one campaign: description, objective, owner, budget, targets, performance and recent activity.",
      inputSchema: z.object({ campaign: z.string(), filters: filterSchema.optional() }),
      execute: async ({ campaign, filters }) => {
        const d = await ds(); const r = resolve(d, campaign);
        if (!r.match) return { error: r.ambiguous.length ? `Ambiguous: ${r.ambiguous.join(", ")}` : `No campaign matches "${campaign}"` };
        const { f } = toFilters(d, { ...filters, campaign: undefined }); const o = computeOverview(d, f);
        const { data: log } = await sb.from("activity_log").select("action,field,old_value,new_value,created_at").eq("entity_type", "campaign").eq("entity_id", r.match.id).order("created_at", { ascending: false }).limit(8);
        return { dataBasis: basis(o, d), campaign: r.match, performance: o.campaigns.find((c) => c.id === r.match!.id), tasks: d.tasks.filter((t) => t.campaign_id === r.match!.id).map((t) => ({ title: t.title, status: t.status, owner: t.owner, due: t.due_date })), recentActivity: log ?? [] };
      },
    }),
    create_task: tool({
      description: "PREPARE a task proposal (does NOT save). The user must click Confirm on the card. Use after the user asks to create a task.",
      inputSchema: z.object({ title: z.string().min(2).max(200), description: z.string().max(1000).optional(), owner: z.string().optional(),
        campaign: z.string().optional(), priority: z.enum(PRIORITY).default("medium"), due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
      execute: async (a) => {
        const d = await ds(); const warnings: string[] = [];
        const cm = a.campaign ? resolve(d, a.campaign) : null;
        if (a.campaign && !cm?.match) warnings.push(cm?.ambiguous.length ? `Campaign ambiguous: ${cm.ambiguous.join(", ")}` : `Campaign "${a.campaign}" not found; task would have no campaign.`);
        let owner = a.owner ?? null;
        if (owner) { const tm = d.teamMembers.find((m) => m.active_status && m.name.toLowerCase().includes(owner!.toLowerCase())); if (tm) owner = tm.name; else warnings.push(`"${owner}" is not in the team list; saved as free text.`); }
        return { requiresConfirmation: true, status: "awaiting_confirmation", kind: "create_task" as const, warnings,
          proposal: { kind: "create_task" as const, task: { title: a.title, description: a.description ?? null, owner, campaign_id: cm?.match?.id ?? null, campaign_name: cm?.match?.name ?? null, priority: a.priority, status: "todo" as const, due_date: a.due_date ?? null } } };
      },
    }),
    update_campaign: tool({
      description: "PREPARE a campaign change (budget, targets, owner, status) with a before/after preview (does NOT save). The user must click Confirm.",
      inputSchema: z.object({ campaign: z.string(), patch: z.object({ budget: z.number().min(0).optional(), target_registrations: z.number().int().min(0).optional(),
        target_attendees: z.number().int().min(0).optional(), owner: z.string().optional(), status: z.enum(CAMPAIGN_STATUS).optional() }) }),
      execute: async ({ campaign, patch }) => {
        const d = await ds(); const r = resolve(d, campaign);
        if (!r.match) return { error: r.ambiguous.length ? `Ambiguous: ${r.ambiguous.join(", ")}` : `No campaign matches "${campaign}"` };
        const c = r.match as any; const changes = Object.entries(patch).filter(([, v]) => v !== undefined).map(([field, to]) => ({ field, from: c[field] ?? null, to }));
        if (!changes.length) return { error: "No changes specified." };
        return { requiresConfirmation: true, status: "awaiting_confirmation", kind: "update_campaign" as const, campaign: c.name, changes,
          proposal: { kind: "update_campaign" as const, campaign_id: c.id, campaign_name: c.name, patch: Object.fromEntries(changes.map((x) => [x.field, x.to])) } };
      },
    }),
  };
}
