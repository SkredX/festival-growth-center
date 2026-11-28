import { COLS } from "@/config/columns";
import type { AppCampaign, Checkin, Engagement, HistoryEvent, MarketingDay, Person, Registration, TargetVersion } from "@/types";

export type Row = Record<string, unknown>;

export const snake = (k: string) => k.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
export const normRow = (r: Row): Row => Object.fromEntries(Object.entries(r).map(([k, v]) => [snake(k), v]));

export function pick(row: Row, aliases: readonly string[]): unknown {
  for (const a of aliases) {
    const v = row[a];
    if (v !== undefined && v !== null && String(v).trim() !== "") return v;
  }
  return undefined;
}
export const str = (v: unknown): string | null => (v === undefined || v === null || String(v).trim() === "" ? null : String(v).trim());
export const lower = (v: unknown): string => (str(v) ?? "").toLowerCase();

/** Numbers tolerate currency symbols, thousands separators and accounting negatives "(1,200)". */
export function num(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const s = str(v);
  if (!s) return 0;
  const neg = /^\(.*\)$/.test(s) || s.startsWith("-");
  const n = parseFloat(s.replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? (neg ? -n : n) : 0;
}

/** Returns an ISO timestamp, or null for missing/invalid dates (never throws). */
export function toIso(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const d = v instanceof Date ? v : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
export const dayOf = (iso: string | null) => (iso ? iso.slice(0, 10) : null);

export function normStatus(v: unknown): string {
  const s = lower(v).replace(/[\s-]+/g, "_");
  if (s === "canceled") return "cancelled";
  if (s === "wait_listed" || s === "waitlist" || s === "wait_list") return "waitlisted";
  if (s === "registered" || s === "complete" || s === "completed") return "confirmed";
  return s;
}

export function toPeople(rows: Row[]): Person[] {
  return rows.map(normRow).flatMap((r) => {
    const id = str(pick(r, COLS.person_id));
    if (!id) return [];
    return [{
      person_id: id,
      person_type: lower(pick(r, COLS.person_type)),
      segment: str(pick(r, COLS.segment)),
      acquisition_source: str(pick(r, COLS.acquisition_source)),
    }];
  });
}

export function toEngagements(rows: Row[]): Engagement[] {
  return rows.map(normRow).flatMap((r) => {
    const pid = str(pick(r, COLS.person_id));
    if (!pid) return [];
    return [{ person_id: pid, campaign_id: str(pick(r, COLS.campaign_id)), activity: str(pick(r, COLS.engagement_activity)), at: toIso(pick(r, COLS.engagement_at)) }];
  });
}

export function toRegistrations(rows: Row[]): Registration[] {
  return rows.map(normRow).flatMap((r) => {
    const id = str(pick(r, COLS.registration_id));
    if (!id) return [];
    return [{
      registration_id: id, person_id: str(pick(r, COLS.person_id)), campaign_id: str(pick(r, COLS.campaign_id)),
      created_at: toIso(pick(r, COLS.reg_created_at)), channel: str(pick(r, COLS.channel)),
    }];
  });
}

export function toHistory(rows: Row[]): HistoryEvent[] {
  return rows.map(normRow).flatMap((r, i) => {
    const id = str(pick(r, COLS.registration_id));
    const at = toIso(pick(r, COLS.effective_at));
    const status = normStatus(pick(r, COLS.status));
    if (!id || !at || !status) return []; // invalid events are reported by the validator, never crash analytics
    return [{ registration_id: id, status, effective_at: at, seq: i }];
  });
}

/** Exact repeated records share an event identifier; fall back to the whole row if no identifier exists. */
export function toCheckins(rows: Row[]): Checkin[] {
  return rows.map(normRow).map((r) => ({
    event_key: str(pick(r, COLS.checkin_event_id)) ?? `row:${JSON.stringify(r)}`,
    person_id: str(pick(r, COLS.person_id)),
    result: lower(pick(r, COLS.result)),
    verification: lower(pick(r, COLS.verification)),
    at: toIso(pick(r, COLS.checkin_at)),
  }));
}

export function toMarketing(rows: Row[]): MarketingDay[] {
  return rows.map(normRow).map((r) => {
    const flags = COLS.ledger_flags.map((c) => lower(r[c])).join(" | ");
    const dup = ["true", "yes", "1", "y"].includes(lower(pick(r, COLS.duplicate_flag)));
    let reason: string | null = null;
    if (/draft|quote/.test(flags)) reason = "draft_quote";
    else if (dup || /duplicate|import[ _]copy/.test(flags)) reason = "duplicate_import";
    return {
      date: dayOf(toIso(pick(r, COLS.date))),
      campaign_id: str(pick(r, COLS.campaign_id)),
      channel: str(pick(r, COLS.channel)),
      reach: num(pick(r, COLS.reach)), impressions: num(pick(r, COLS.impressions)),
      clicks: num(pick(r, COLS.clicks)), sessions: num(pick(r, COLS.sessions)),
      reg_starts: num(pick(r, COLS.reg_starts)), amount: num(pick(r, COLS.amount)),
      excluded: reason !== null, exclude_reason: reason,
    };
  });
}

/** Maps a free-text target name onto a canonical metric key. */
export function canonicalMetric(raw: string): string {
  const s = raw.toLowerCase();
  if (/attend|verified|footfall|entry/.test(s)) return "verified_attendees";
  if (/regist/.test(s)) return "registrations";
  if (/budget|spend/.test(s)) return "budget";
  if (/convers/.test(s)) return "attendance_conversion";
  return snake(raw);
}

export function toTargets(rows: Row[]): Omit<TargetVersion, "id">[] {
  return rows.map(normRow).flatMap((r) => {
    const metric = str(pick(r, COLS.target_metric));
    const eff = dayOf(toIso(pick(r, COLS.target_effective)));
    const value = num(pick(r, COLS.target_value));
    if (!metric || !eff) return [];
    return [{ metric: canonicalMetric(metric), value, effective_from: eff, campaign_id: null, source_type: "historical_actual" as const, note: `source target: ${metric}` }];
  });
}

export function sourceCampaignToApp(row: Row): Omit<AppCampaign, "id"> | null {
  const r = normRow(row);
  const sid = str(r["campaign_id"] ?? r["id"]);
  if (!sid) return null;
  return {
    source_campaign_id: sid, name: str(pick(r, ["campaign_name", "name", "title"])) ?? sid,
    channel: str(pick(r, COLS.channel)), description: str(r["description"]), objective: str(r["objective"]),
    audience: str(pick(r, ["audience", "target_audience"])), owner: str(pick(r, COLS.owner)),
    budget: Math.max(0, num(pick(r, COLS.budget))), target_registrations: null, target_attendees: null,
    start_date: dayOf(toIso(pick(r, ["start_date", "start"]))), end_date: dayOf(toIso(pick(r, ["end_date", "end"]))),
    status: "completed", source_type: "historical_actual", notes: null,
  };
}
