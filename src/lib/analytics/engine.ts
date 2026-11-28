/**
 * Central analytics engine. PURE functions over a Dataset: used by the dashboard,
 * campaign pages, audience page AND the AI analyst tools. No calculation lives anywhere else.
 */
import type { AppCampaign, Dataset, Filters, SourceType, TargetVersion } from "@/types";

const COMPLETED_STATUSES = new Set(["confirmed", "waitlisted", "cancelled"]);
export const safeDiv = (a: number, b: number): number | null => (b > 0 ? a / b : null);
const IST_OFFSET_MS = 5.5 * 3600_000;
const day = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
};
const endOfDay = (d: string) => new Date(`${d}T23:59:59.999+05:30`).toISOString();
const startOfDay = (d: string) => new Date(`${d}T00:00:00.000+05:30`).toISOString();

// ---------- primitives (individually tested) ----------

/** Latest status per registration_id at `asOf`, by effective_at (ties: later row wins). Never sums events. */
export function latestStatusAsOf(history: Dataset["history"], asOf: string): Map<string, string> {
  const best = new Map<string, { at: string; seq: number; status: string }>();
  for (const h of history) {
    if (h.effective_at > asOf) continue;
    const cur = best.get(h.registration_id);
    if (!cur || h.effective_at > cur.at || (h.effective_at === cur.at && h.seq > cur.seq)) {
      best.set(h.registration_id, { at: h.effective_at, seq: h.seq, status: h.status });
    }
  }
  return new Map([...best].map(([k, v]) => [k, v.status]));
}

/** Distinct external person_ids with an admitted+verified entry. Repeated event records are deduplicated by event key. */
export function verifiedExternalAttendees(
  checkins: Dataset["checkins"], externalIds: Set<string>, opts: { from?: string | null; asOf: string },
): Map<string, string> {
  const seen = new Set<string>();
  const first = new Map<string, string>(); // person_id -> first valid entry timestamp
  for (const c of checkins) {
    if (seen.has(c.event_key)) continue;
    seen.add(c.event_key);
    if (c.result !== "admitted" || c.verification !== "verified") continue;
    if (!c.person_id || !externalIds.has(c.person_id)) continue;
    if (!c.at || c.at > opts.asOf || (opts.from && c.at < opts.from)) continue;
    const cur = first.get(c.person_id);
    if (!cur || c.at < cur) first.set(c.person_id, c.at);
  }
  return first;
}

/** Target version effective at `asOf` (NOT the latest version overall). */
export function targetAsOf(targets: TargetVersion[], metric: string, asOf: string, campaignId: string | null = null): TargetVersion | null {
  const d = day(asOf);
  const c = targets.filter((t) => t.metric === metric && t.campaign_id === campaignId && t.effective_from <= d)
    .sort((a, b) => (a.effective_from < b.effective_from ? 1 : -1));
  return c[0] ?? null;
}

export function defaultAsOf(ds: Dataset): string {
  if (ds.settings.reporting_to) return endOfDay(ds.settings.reporting_to);
  const stamps: string[] = [];
  ds.history.forEach((h) => stamps.push(h.effective_at));
  ds.checkins.forEach((c) => c.at && stamps.push(c.at));
  ds.marketing.forEach((m) => m.date && stamps.push(endOfDay(m.date)));
  return stamps.length ? stamps.reduce((a, b) => (a > b ? a : b)) : new Date().toISOString();
}

// ---------- scope ----------

interface Scope {
  asOf: string; from: string | null; campaigns: AppCampaign[]; srcToApp: Map<string, string>;
  campaignRestricted: boolean; allowedAppIds: Set<string>; externalIds: Set<string>; allExternalCount: number;
}

function buildScope(ds: Dataset, f: Filters): Scope {
  const asOf = f.to ? endOfDay(f.to) : defaultAsOf(ds);
  const from = f.from ? startOfDay(f.from) : ds.settings.reporting_from ? startOfDay(ds.settings.reporting_from) : null;
  const srcToApp = new Map<string, string>();
  ds.campaigns.forEach((c) => c.source_campaign_id && srcToApp.set(c.source_campaign_id, c.id));
  const campaignRestricted = Boolean(f.campaignId || f.channel || f.sourceType);
  const campaigns = ds.campaigns.filter((c) =>
    (!f.campaignId || c.id === f.campaignId) && (!f.channel || (c.channel ?? "").toLowerCase() === f.channel.toLowerCase()) &&
    (!f.sourceType || c.source_type === f.sourceType));
  const people = ds.people.filter((p) => p.person_type === "external" && (!f.segment || p.segment === f.segment));
  return {
    asOf, from, campaigns, srcToApp, campaignRestricted, allowedAppIds: new Set(campaigns.map((c) => c.id)),
    externalIds: new Set(people.map((p) => p.person_id)), allExternalCount: people.length,
  };
}

const appCampaignId = (s: Scope, srcId: string | null) => (srcId ? s.srcToApp.get(srcId) ?? null : null);
const inCampaignScope = (s: Scope, appId: string | null) => (s.campaignRestricted ? appId !== null && s.allowedAppIds.has(appId) : true);

// ---------- results ----------

export interface CampaignPerf {
  id: string; name: string; channel: string | null; owner: string | null; status: string; source_type: SourceType;
  budget: number; spend: number; registrations: number; confirmed: number; verified: number;
  cac: number | null; budgetUtilisation: number | null; targetRegistrations: number | null; targetAttendees: number | null;
  registrationTargetPct: number | null; attendeeTargetPct: number | null; hasActuals: boolean;
}
export interface FunnelStage { key: string; label: string; value: number; unit: "events" | "people" | "registrations"; note: string }
export interface Alert { id: string; severity: "info" | "warning" | "critical"; title: string; detail: string; campaignId?: string }

export interface Overview {
  asOf: string; from: string | null; hasActuals: boolean;
  kpis: {
    identifiedExternal: number; registrations: number; confirmed: number; verifiedAttendees: number;
    attendanceConversion: number | null; registrationConversion: number | null; spend: number; unattributedSpend: number;
    costPerVerified: number | null; attendeeTarget: number | null; targetAchievement: number | null;
    totalBudget: number; remainingBudget: number;
  };
  funnel: FunnelStage[];
  trends: { date: string; registrations: number; verified: number }[];
  campaigns: CampaignPerf[];
  statusDistribution: { status: string; count: number }[];
  alerts: Alert[];
  excludedLedger: { draft_quote: number; duplicate_import: number };
  reachNote: string;
}

export function computeOverview(ds: Dataset, f: Filters = {}): Overview {
  const s = buildScope(ds, f);
  const statuses = latestStatusAsOf(ds.history, s.asOf);

  // registrations in scope (external persons only; person_id is identity)
  const firstEvent = new Map<string, string>();
  ds.history.forEach((h) => { const c = firstEvent.get(h.registration_id); if (!c || h.effective_at < c) firstEvent.set(h.registration_id, h.effective_at); });
  const everCompleted = new Set(ds.history.filter((h) => h.effective_at <= s.asOf && COMPLETED_STATUSES.has(h.status)).map((h) => h.registration_id));

  const personCampaign = new Map<string, { at: string; app: string | null }>(); // first-touch attribution
  const regs = ds.registrations.filter((r) => {
    if (!r.person_id || !s.externalIds.has(r.person_id)) return false;
    const created = r.created_at ?? firstEvent.get(r.registration_id) ?? null;
    if (!created || created > s.asOf || (s.from && created < s.from)) return false;
    return inCampaignScope(s, appCampaignId(s, r.campaign_id));
  });
  ds.registrations.forEach((r) => {
    if (!r.person_id) return;
    const created = r.created_at ?? firstEvent.get(r.registration_id) ?? "9999";
    const cur = personCampaign.get(r.person_id);
    if (!cur || created < cur.at) personCampaign.set(r.person_id, { at: created, app: appCampaignId(s, r.campaign_id) });
  });

  const regByStatus = new Map<string, number>();
  let confirmed = 0; let completed = 0;
  const confirmedPeople = new Set<string>();
  regs.forEach((r) => {
    const st = statuses.get(r.registration_id) ?? "unknown";
    regByStatus.set(st, (regByStatus.get(st) ?? 0) + 1);
    if (st === "confirmed") { confirmed++; confirmedPeople.add(r.person_id!); }
    if (everCompleted.has(r.registration_id)) completed++;
  });

  const verifiedAll = verifiedExternalAttendees(ds.checkins, s.externalIds, { from: s.from, asOf: s.asOf });
  const verified = new Map([...verifiedAll].filter(([pid]) => inCampaignScope(s, personCampaign.get(pid)?.app ?? null)));
  const verifiedConfirmed = [...verified.keys()].filter((p) => confirmedPeople.has(p)).length;

  // identified people: external persons with a registration or engagement in scope
  const identified = new Set<string>();
  regs.forEach((r) => identified.add(r.person_id!));
  ds.engagements.forEach((e) => {
    if (s.externalIds.has(e.person_id) && inCampaignScope(s, appCampaignId(s, e.campaign_id))) identified.add(e.person_id);
  });
  const identifiedCount = s.campaignRestricted ? identified.size : s.allExternalCount;

  // marketing ledger (net of credits; draft quotes and duplicate imports excluded)
  const mk = ds.marketing.filter((m) => {
    if (m.date && (m.date > day(s.asOf) || (s.from && m.date < day(s.from)))) return false;
    return inCampaignScope(s, appCampaignId(s, m.campaign_id));
  });
  const excludedLedger = { draft_quote: 0, duplicate_import: 0 };
  mk.forEach((m) => { if (m.exclude_reason === "draft_quote") excludedLedger.draft_quote++; if (m.exclude_reason === "duplicate_import") excludedLedger.duplicate_import++; });
  const live = mk.filter((m) => !m.excluded);
  const spend = live.reduce((a, m) => a + m.amount, 0);
  const unattributedSpend = live.filter((m) => !appCampaignId(s, m.campaign_id)).reduce((a, m) => a + m.amount, 0);
  const sum = (k: "impressions" | "clicks" | "sessions" | "reg_starts") => live.reduce((a, m) => a + m[k], 0);

  // per-campaign
  const perf: CampaignPerf[] = s.campaigns.map((c) => {
    const cSpend = live.filter((m) => appCampaignId(s, m.campaign_id) === c.id).reduce((a, m) => a + m.amount, 0);
    const cRegs = regs.filter((r) => appCampaignId(s, r.campaign_id) === c.id);
    const cConfirmed = cRegs.filter((r) => statuses.get(r.registration_id) === "confirmed").length;
    const cVerified = [...verified.keys()].filter((p) => personCampaign.get(p)?.app === c.id).length;
    const hasActuals = c.source_type === "historical_actual";
    const tr = targetAsOf(ds.targets, "registrations", s.asOf, c.id)?.value ?? c.target_registrations;
    const ta = targetAsOf(ds.targets, "verified_attendees", s.asOf, c.id)?.value ?? c.target_attendees;
    return {
      id: c.id, name: c.name, channel: c.channel, owner: c.owner, status: c.status, source_type: c.source_type,
      budget: c.budget, spend: cSpend, registrations: cRegs.length, confirmed: cConfirmed, verified: cVerified,
      cac: safeDiv(cSpend, cVerified), budgetUtilisation: safeDiv(cSpend, c.budget),
      targetRegistrations: tr ?? null, targetAttendees: ta ?? null,
      registrationTargetPct: tr ? cRegs.length / tr : null, attendeeTargetPct: ta ? cVerified / ta : null, hasActuals,
    };
  });

  const campaignBudget = s.campaigns.filter((c) => c.status !== "archived").reduce((a, c) => a + c.budget, 0);
  const budgetTarget = targetAsOf(ds.targets, "budget", s.asOf)?.value ?? null;
  const totalBudget = ds.settings.thresholds.total_budget_limit ?? (campaignBudget > 0 ? campaignBudget : budgetTarget ?? 0);
  const attendeeTarget = targetAsOf(ds.targets, "verified_attendees", s.asOf)?.value ?? null;

  // trends
  const regDay = new Map<string, number>(); const verDay = new Map<string, number>();
  regs.forEach((r) => { const c = r.created_at ?? firstEvent.get(r.registration_id); if (c) regDay.set(day(c), (regDay.get(day(c)) ?? 0) + 1); });
  verified.forEach((at) => verDay.set(day(at), (verDay.get(day(at)) ?? 0) + 1));
  const dates = [...new Set([...regDay.keys(), ...verDay.keys()])].sort();
  const trends = dates.map((d) => ({ date: d, registrations: regDay.get(d) ?? 0, verified: verDay.get(d) ?? 0 }));

  const funnel: FunnelStage[] = [
    { key: "impressions", label: "Impressions", value: sum("impressions"), unit: "events", note: "Anonymous, platform-reported; not unique people" },
    { key: "clicks", label: "Clicks", value: sum("clicks"), unit: "events", note: "Anonymous click events; not registrations" },
    { key: "sessions", label: "Landing sessions", value: sum("sessions"), unit: "events", note: "Sessions, not necessarily unique people" },
    { key: "identified", label: "Identified people", value: identifiedCount, unit: "people", note: "Unique external person_id" },
    { key: "starts", label: "Registration starts", value: sum("reg_starts"), unit: "events", note: "Started, not completed" },
    { key: "completed", label: "Completed registrations", value: completed, unit: "registrations", note: "Reached confirmed/waitlisted/cancelled" },
    { key: "confirmed", label: "Confirmed registrations", value: confirmed, unit: "registrations", note: "Latest status = confirmed" },
    { key: "verified", label: "Verified attendees", value: verified.size, unit: "people", note: "Distinct external person_id, admitted + verified" },
  ];

  const overview: Overview = {
    asOf: s.asOf, from: s.from, hasActuals: ds.hasHistoricalData,
    kpis: {
      identifiedExternal: identifiedCount, registrations: regs.length, confirmed, verifiedAttendees: verified.size,
      attendanceConversion: safeDiv(verifiedConfirmed, confirmedPeople.size), registrationConversion: safeDiv(completed, regs.length),
      spend, unattributedSpend, costPerVerified: safeDiv(spend, verified.size), attendeeTarget,
      targetAchievement: attendeeTarget ? verified.size / attendeeTarget : null, totalBudget, remainingBudget: totalBudget - spend,
    },
    funnel, trends, campaigns: perf,
    statusDistribution: [...regByStatus].map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count),
    alerts: [], excludedLedger,
    reachNote: "Daily reported reach is NOT summed: overlap across days is unknown, so globally unique reach cannot be established from this data.",
  };
  overview.alerts = buildAlerts(ds, overview, s);
  return overview;
}

function buildAlerts(ds: Dataset, o: Overview, s: Scope): Alert[] {
  const th = ds.settings.thresholds; const out: Alert[] = [];
  for (const c of o.campaigns) {
    if (c.budget > 0 && c.budgetUtilisation !== null && c.budgetUtilisation >= th.budget_alert_pct) {
      out.push({ id: `budget-${c.id}`, severity: c.budgetUtilisation >= 1 ? "critical" : "warning", campaignId: c.id,
        title: `${c.name}: ${Math.round(c.budgetUtilisation * 100)}% of budget used`, detail: `Spend ${Math.round(c.spend)} of budget ${Math.round(c.budget)}.` });
    }
    if (c.cac !== null) {
      const abs = th.cac_alert_inr !== null && c.cac > th.cac_alert_inr;
      const rel = o.kpis.costPerVerified !== null && c.verified >= 5 && c.cac > o.kpis.costPerVerified * th.cac_relative_multiple;
      if (abs || rel) out.push({ id: `cac-${c.id}`, severity: "warning", campaignId: c.id, title: `${c.name}: CAC above threshold`,
        detail: `CAC ${Math.round(c.cac)} vs ${abs ? `limit ${th.cac_alert_inr}` : `${th.cac_relative_multiple}x overall cost per verified attendee (${Math.round(o.kpis.costPerVerified!)})`}.` });
    }
  }
  if (th.min_attendance_conversion !== null && o.kpis.attendanceConversion !== null && o.kpis.attendanceConversion < th.min_attendance_conversion) {
    out.push({ id: "att-conv", severity: "warning", title: "Attendance conversion below target",
      detail: `${(o.kpis.attendanceConversion * 100).toFixed(1)}% vs minimum ${(th.min_attendance_conversion * 100).toFixed(0)}%.` });
  }
  const withSpend = o.campaigns.filter((c) => c.hasActuals && c.spend > 0);
  if (withSpend.length >= 3) {
    const med = [...withSpend].map((c) => c.registrations).sort((a, b) => a - b)[Math.floor(withSpend.length / 2)];
    withSpend.filter((c) => med > 0 && c.registrations < med * 0.25).forEach((c) =>
      out.push({ id: `low-${c.id}`, severity: "info", campaignId: c.id, title: `${c.name}: very low registrations`,
        detail: `${c.registrations} registrations vs median ${med} across campaigns with spend.` }));
  }
  // registration momentum: last 7 days of data vs the 7 before (needs >= 14 days)
  if (o.trends.length >= 14) {
    const last = o.trends.slice(-7).reduce((a, t) => a + t.registrations, 0);
    const prev = o.trends.slice(-14, -7).reduce((a, t) => a + t.registrations, 0);
    if (prev >= 20 && last < prev * 0.7) out.push({ id: "reg-decline", severity: "warning", title: "Registration pace declining",
      detail: `${last} registrations in the latest 7 reported days vs ${prev} in the 7 before (${Math.round((last / prev - 1) * 100)}%).` });
  }
  const today = new Date().toISOString().slice(0, 10);
  const overdue = ds.tasks.filter((t) => t.due_date && t.due_date < today && t.status !== "completed" && t.status !== "archived");
  if (overdue.length) out.push({ id: "overdue", severity: "warning", title: `${overdue.length} overdue task${overdue.length > 1 ? "s" : ""}`,
    detail: overdue.slice(0, 3).map((t) => t.title).join("; ") });
  void s;
  return out;
}

// ---------- comparisons, what-if, forecast ----------

export function compareCampaigns(o: Overview, ids: string[]) {
  const rows = o.campaigns.filter((c) => ids.includes(c.id));
  return rows.map((c) => ({ ...c, conversionToVerified: safeDiv(c.verified, c.registrations) }));
}

export interface BudgetScenario {
  label: "simulated_scenario"; campaign: string; currentBudget: number; newBudget: number; spendToDate: number;
  currentUtilisation: number | null; newUtilisation: number | null; budgetBelowSpend: boolean; estimatedAttendeeChange: number | null; assumptions: string[];
}
/** Deterministic what-if. Assumes constant average CAC for the changed budget - a SIMULATION, not an actual. */
export function simulateBudgetChange(c: CampaignPerf, delta: number): BudgetScenario {
  const newBudget = Math.max(0, c.budget + delta);
  const assumptions = ["Budget change is applied to the campaign budget field only; historical spend is unchanged."];
  let est: number | null = null;
  if (c.cac !== null && c.cac > 0 && c.verified >= 10) {
    est = delta / c.cac;
    assumptions.push(`Assumes marginal CAC equals current average CAC (${Math.round(c.cac)}); returns usually diminish, so treat as indicative.`);
  } else assumptions.push("Attendee impact not estimated: needs a defined CAC based on at least 10 verified attendees.");
  return { label: "simulated_scenario", campaign: c.name, currentBudget: c.budget, newBudget, spendToDate: c.spend,
    currentUtilisation: safeDiv(c.spend, c.budget), newUtilisation: safeDiv(c.spend, newBudget), budgetBelowSpend: newBudget < c.spend,
    estimatedAttendeeChange: est, assumptions };
}

export interface Forecast { metric: string; estimate: number | null; method: string; assumptions: string[]; warning: string | null }
/** Run-rate projection of cumulative registrations; refuses to project from fewer than 14 observed days. */
export function forecastRegistrations(trends: Overview["trends"], daysAhead: number): Forecast {
  const method = "Average of the last 7 reported days x days ahead, added to the cumulative total";
  if (trends.length < 14) return { metric: "registrations", estimate: null, method, assumptions: [], warning: `Only ${trends.length} days of data; at least 14 are needed for a projection.` };
  const total = trends.reduce((a, t) => a + t.registrations, 0);
  const rate = trends.slice(-7).reduce((a, t) => a + t.registrations, 0) / 7;
  return { metric: "registrations", estimate: Math.round(total + rate * daysAhead), method,
    assumptions: [`Daily rate stays at ${rate.toFixed(1)}/day`, "No seasonality, campaign launches or event-date surge modelled"], warning: "Estimate only; not a historical actual." };
}

// ---------- audience ----------

export function computeAudience(ds: Dataset, f: Filters = {}, search = "") {
  const s = buildScope(ds, f);
  const statuses = latestStatusAsOf(ds.history, s.asOf);
  const count = <T,>(items: T[], key: (t: T) => string) => {
    const m = new Map<string, number>(); items.forEach((i) => m.set(key(i), (m.get(key(i)) ?? 0) + 1));
    return [...m].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  };
  const allPeople = ds.people.filter((p) => !f.segment || p.segment === f.segment);
  const campaignName = new Map(ds.campaigns.map((c) => [c.id, c.name]));
  const regs = ds.registrations.filter((r) => {
    if (!r.person_id) return false;
    const p = allPeople.find((x) => x.person_id === r.person_id); // small-scale lookup; fine for assignment data volume
    return Boolean(p) && p!.person_type === "external" && inCampaignScope(s, appCampaignId(s, r.campaign_id));
  });
  const q = search.trim().toLowerCase();
  const records = regs.map((r) => ({ registration_id: r.registration_id, person_id: r.person_id!, campaign: campaignName.get(appCampaignId(s, r.campaign_id) ?? "") ?? "Unattributed",
    status: statuses.get(r.registration_id) ?? "unknown", created_at: r.created_at }))
    .filter((r) => !q || r.person_id.toLowerCase().includes(q) || r.registration_id.toLowerCase().includes(q) || r.campaign.toLowerCase().includes(q) || r.status.includes(q));
  return {
    asOf: s.asOf,
    peopleByType: count(allPeople, (p) => p.person_type || "unknown"),
    statusDistribution: count(regs, (r) => statuses.get(r.registration_id) ?? "unknown"),
    acquisitionSources: count(allPeople.filter((p) => p.person_type === "external"), (p) => p.acquisition_source ?? "unknown"),
    campaignContribution: count(regs, (r) => campaignName.get(appCampaignId(s, r.campaign_id) ?? "") ?? "Unattributed"),
    segments: count(allPeople.filter((p) => p.person_type === "external"), (p) => p.segment ?? "unknown"),
    engagement: count(ds.engagements.filter((e) => s.externalIds.has(e.person_id)), (e) => e.activity ?? "unspecified"),
    records: records.slice(0, 300), totalRecords: records.length,
  };
}

export function budgetStatus(o: Overview) {
  return { totalBudget: o.kpis.totalBudget, spend: o.kpis.spend, remaining: o.kpis.remainingBudget, unattributedSpend: o.kpis.unattributedSpend,
    utilisation: safeDiv(o.kpis.spend, o.kpis.totalBudget),
    campaigns: o.campaigns.map((c) => ({ id: c.id, name: c.name, budget: c.budget, spend: c.spend, utilisation: c.budgetUtilisation })) };
}

// ---------- funnel transitions ----------

export interface FunnelStep { from: string; to: string; ratio: number | null; dropOff: number | null; comparable: boolean; caveat: string }
/** Conversion between adjacent stages. `comparable` is false when the units differ (e.g. sessions -> people), so ratios there are indicative only. */
export function funnelTransitions(funnel: FunnelStage[]): FunnelStep[] {
  return funnel.slice(1).map((cur, i) => {
    const prev = funnel[i];
    const comparable = prev.unit === cur.unit || cur.key === "verified";
    const ratio = safeDiv(cur.value, prev.value);
    return { from: prev.label, to: cur.label, ratio, dropOff: ratio === null ? null : 1 - ratio, comparable,
      caveat: comparable ? "" : `Different units (${prev.unit} -> ${cur.unit}); indicative only, not a per-person conversion.` };
  });
}
export function largestDropoff(funnel: FunnelStage[]): FunnelStep | null {
  const c = funnelTransitions(funnel).filter((t) => t.comparable && t.dropOff !== null);
  return c.length ? c.reduce((a, b) => (b.dropOff! > a.dropOff! ? b : a)) : null;
}
