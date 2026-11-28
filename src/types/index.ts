export type SourceType = "historical_actual" | "planning_assumption" | "user_created" | "simulated_scenario";
export type CampaignStatus = "draft" | "active" | "paused" | "completed" | "archived";
export type TaskStatus = "todo" | "in_progress" | "under_review" | "completed" | "archived";
export type Priority = "low" | "medium" | "high" | "urgent";

export interface Person { person_id: string; person_type: string; segment: string | null; acquisition_source: string | null }
export interface Engagement { person_id: string; campaign_id: string | null; activity: string | null; at: string | null }
export interface Registration { registration_id: string; person_id: string | null; campaign_id: string | null; created_at: string | null; channel: string | null }
export interface HistoryEvent { registration_id: string; status: string; effective_at: string; seq: number }
export interface Checkin { event_key: string; person_id: string | null; result: string; verification: string; at: string | null }
export interface MarketingDay {
  date: string | null; campaign_id: string | null; channel: string | null;
  reach: number; impressions: number; clicks: number; sessions: number; reg_starts: number;
  amount: number; excluded: boolean; exclude_reason: string | null;
}
export interface AppCampaign {
  id: string; source_campaign_id: string | null; name: string; channel: string | null; description: string | null;
  objective: string | null; audience: string | null; owner: string | null; budget: number;
  target_registrations: number | null; target_attendees: number | null;
  start_date: string | null; end_date: string | null; status: CampaignStatus; source_type: SourceType; notes: string | null;
}
export interface TargetVersion { id: string; metric: string; value: number; effective_from: string; campaign_id: string | null; source_type: SourceType; note: string | null }
export interface Task {
  id: string; title: string; description: string | null; campaign_id: string | null; owner: string | null;
  priority: Priority; status: TaskStatus; due_date: string | null; created_at: string; completed_at: string | null;
}
export interface TeamMember { id: string; name: string; email: string | null; role: string | null; active_status: boolean }
export interface Thresholds {
  budget_alert_pct: number;               // alert when spend >= this share of campaign budget
  cac_alert_inr: number | null;           // absolute CAC ceiling; null = use relative rule only
  cac_relative_multiple: number;          // alert when CAC > multiple x overall cost per verified attendee
  min_attendance_conversion: number | null; // e.g. 0.6; null = disabled
  total_budget_limit: number | null;      // festival-wide marketing cap (optional)
}
export interface Settings {
  event_name: string;
  reporting_from: string | null;
  reporting_to: string | null;
  thresholds: Thresholds;
  ai_provider: "gemini" | "openrouter" | null;
}
export interface Dataset {
  people: Person[]; engagements: Engagement[]; registrations: Registration[]; history: HistoryEvent[];
  checkins: Checkin[]; marketing: MarketingDay[]; campaigns: AppCampaign[]; targets: TargetVersion[];
  tasks: Task[]; teamMembers: TeamMember[]; settings: Settings;
  /** true when no historical workbook rows have been imported */
  hasHistoricalData: boolean;
}
export interface Filters {
  from?: string; to?: string; campaignId?: string; channel?: string; segment?: string; sourceType?: SourceType;
}
