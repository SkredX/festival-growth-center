import type { Dataset } from "@/types";

/** Synthetic TEST fixture only - not assignment data and never imported into the app. */
export function fixture(): Dataset {
  return {
    hasHistoricalData: true,
    people: [
      { person_id: "P1", person_type: "external", segment: "college", acquisition_source: "social" },
      { person_id: "P2", person_type: "external", segment: "college", acquisition_source: "social" },
      { person_id: "P3", person_type: "external", segment: "college", acquisition_source: "referral" },
      { person_id: "P4", person_type: "internal", segment: "college", acquisition_source: null },
    ],
    engagements: [{ person_id: "P1", campaign_id: "C1", activity: "page_view", at: "2025-01-01T00:00:00.000Z" }],
    registrations: [
      { registration_id: "R1", person_id: "P1", campaign_id: "C1", created_at: "2025-01-02T10:00:00.000Z", channel: null },
      { registration_id: "R2", person_id: "P2", campaign_id: "C1", created_at: "2025-01-03T10:00:00.000Z", channel: null },
      { registration_id: "R3", person_id: "P3", campaign_id: "C2", created_at: "2025-01-04T10:00:00.000Z", channel: null },
      { registration_id: "R4", person_id: "P4", campaign_id: "C1", created_at: "2025-01-04T10:00:00.000Z", channel: null },
    ],
    history: [
      { registration_id: "R1", status: "interested", effective_at: "2025-01-02T10:00:00.000Z", seq: 0 },
      { registration_id: "R1", status: "confirmed", effective_at: "2025-01-05T10:00:00.000Z", seq: 1 },
      { registration_id: "R1", status: "cancelled", effective_at: "2025-01-20T10:00:00.000Z", seq: 2 },
      { registration_id: "R2", status: "confirmed", effective_at: "2025-01-03T10:00:00.000Z", seq: 3 },
      { registration_id: "R3", status: "interested", effective_at: "2025-01-04T10:00:00.000Z", seq: 4 },
      { registration_id: "R4", status: "confirmed", effective_at: "2025-01-04T10:00:00.000Z", seq: 5 },
    ],
    checkins: [
      { event_key: "E1", person_id: "P2", result: "admitted", verification: "verified", at: "2025-02-01T09:00:00.000Z" },
      { event_key: "E1", person_id: "P2", result: "admitted", verification: "verified", at: "2025-02-01T09:00:00.000Z" }, // exact repeat
      { event_key: "E2", person_id: "P2", result: "admitted", verification: "verified", at: "2025-02-02T09:00:00.000Z" }, // 2nd entry, same person
      { event_key: "E3", person_id: "P1", result: "denied", verification: "verified", at: "2025-02-01T09:00:00.000Z" },
      { event_key: "E4", person_id: "P3", result: "admitted", verification: "unverified", at: "2025-02-01T09:00:00.000Z" },
      { event_key: "E5", person_id: "P4", result: "admitted", verification: "verified", at: "2025-02-01T09:00:00.000Z" }, // internal
    ],
    marketing: [
      { date: "2025-01-02", campaign_id: "C1", channel: "social", reach: 1000, impressions: 5000, clicks: 200, sessions: 150, reg_starts: 20, amount: 1000, excluded: false, exclude_reason: null },
      { date: "2025-01-03", campaign_id: "C1", channel: "social", reach: 1000, impressions: 5000, clicks: 200, sessions: 150, reg_starts: 20, amount: -200, excluded: false, exclude_reason: null }, // credit
      { date: "2025-01-03", campaign_id: "C1", channel: "social", reach: 0, impressions: 0, clicks: 0, sessions: 0, reg_starts: 0, amount: 999, excluded: true, exclude_reason: "draft_quote" },
      { date: "2025-01-03", campaign_id: null, channel: null, reach: 0, impressions: 0, clicks: 0, sessions: 0, reg_starts: 0, amount: 300, excluded: false, exclude_reason: null }, // unattributed
    ],
    campaigns: [
      { id: "a1", source_campaign_id: "C1", name: "Paid Social", channel: "social", description: null, objective: null, audience: null, owner: "Arjun", budget: 2000, target_registrations: 10, target_attendees: 5, start_date: null, end_date: null, status: "active", source_type: "historical_actual", notes: null },
      { id: "a2", source_campaign_id: "C2", name: "Referral", channel: "referral", description: null, objective: null, audience: null, owner: null, budget: 500, target_registrations: null, target_attendees: null, start_date: null, end_date: null, status: "active", source_type: "historical_actual", notes: null },
      { id: "a3", source_campaign_id: null, name: "IIT Delhi Plan", channel: "campus", description: null, objective: null, audience: null, owner: null, budget: 5000, target_registrations: null, target_attendees: null, start_date: null, end_date: null, status: "draft", source_type: "planning_assumption", notes: null },
    ],
    targets: [
      { id: "t1", metric: "verified_attendees", value: 100, effective_from: "2025-01-01", campaign_id: null, source_type: "historical_actual", note: null },
      { id: "t2", metric: "verified_attendees", value: 200, effective_from: "2025-03-01", campaign_id: null, source_type: "historical_actual", note: null },
    ],
    tasks: [], teamMembers: [],
    settings: { event_name: "Test", reporting_from: null, reporting_to: null, ai_provider: null,
      thresholds: { budget_alert_pct: 0.9, cac_alert_inr: null, cac_relative_multiple: 1.5, min_attendance_conversion: null, total_budget_limit: null } },
  };
}
