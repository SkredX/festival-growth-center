/**
 * SINGLE POINT OF COLUMN MAPPING.
 * The processing pipeline snake_cases every workbook header, then these alias lists
 * (first match wins) map source columns onto the fields the analytics engine needs.
 * If the workbook's Field guide uses a different header, add it here - nothing else changes.
 */
export const COLS = {
  person_id: ["person_id", "personid", "person"],
  person_type: ["person_type", "persontype", "attendee_type", "type"],
  segment: ["audience_segment", "segment", "college_type", "institution", "college", "affiliation"],
  acquisition_source: ["acquisition_source", "source", "first_touch_source", "channel", "referral_source"],
  campaign_id: ["campaign_id", "campaignid", "attributed_campaign_id", "campaign", "utm_campaign"],
  campaign_name: ["campaign_name", "name", "campaign"],
  channel: ["channel", "platform", "medium"],
  owner: ["owner", "campaign_owner", "lead"],
  budget: ["budget", "planned_budget", "budget_inr", "allocated_budget"],
  registration_id: ["registration_id", "reg_id", "registrationid"],
  reg_created_at: ["created_at", "registered_at", "registration_date", "registration_time", "created", "registered_on"],
  status: ["status", "registration_status", "new_status", "state"],
  effective_at: ["effective_at", "effective_date", "changed_at", "status_at", "event_time"],
  result: ["result", "entry_result", "scan_result", "outcome"],
  verification: ["verification", "verification_status", "verified", "id_verification"],
  checkin_event_id: ["event_id", "checkin_id", "scan_id", "record_id", "entry_id"],
  checkin_at: ["checkin_time", "check_in_time", "scanned_at", "timestamp", "checked_in_at", "time", "date"],
  engagement_activity: ["activity", "engagement_type", "interaction", "action", "interest"],
  engagement_at: ["engaged_at", "timestamp", "date", "created_at", "event_time"],
  date: ["date", "day", "report_date", "reporting_date"],
  reach: ["reach", "reported_reach", "daily_reach"],
  impressions: ["impressions"],
  clicks: ["clicks", "link_clicks"],
  sessions: ["landing_page_sessions", "sessions", "landing_sessions", "lp_sessions"],
  reg_starts: ["registration_starts", "reg_starts", "registrations_started", "checkout_starts"],
  amount: ["net_spend", "spend", "amount", "cost", "spend_inr", "amount_inr", "ledger_amount"],
  ledger_flags: ["entry_type", "ledger_status", "line_status", "status", "type", "note", "notes", "remarks", "source_note"],
  duplicate_flag: ["is_duplicate", "duplicate", "duplicate_import", "import_copy"],
  target_metric: ["metric", "target_name", "kpi", "target"],
  target_value: ["target_value", "value", "target"],
  target_effective: ["effective_from", "effective_date", "effective_at", "valid_from", "effective"],
} as const;
