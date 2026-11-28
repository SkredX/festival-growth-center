import { z } from "zod";

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);
const optText = z.preprocess(blank, z.string().trim().max(2000).nullable().optional());
const optDate = z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").nullable().optional());
const optInt = z.preprocess((v) => (blank(v) === null ? null : Number(v)), z.number().int().min(0).nullable().optional());
const money = z.preprocess((v) => (blank(v) === null ? 0 : Number(v)), z.number().min(0).max(1e9));

export const CAMPAIGN_STATUS = ["draft", "active", "paused", "completed", "archived"] as const;
export const TASK_STATUS = ["todo", "in_progress", "under_review", "completed", "archived"] as const;
export const PRIORITY = ["low", "medium", "high", "urgent"] as const;

export const campaignCreate = z.object({
  name: z.string().trim().min(2).max(120), channel: optText, description: optText, objective: optText, audience: optText,
  owner: optText, budget: money, target_registrations: optInt, target_attendees: optInt, start_date: optDate, end_date: optDate,
  status: z.enum(CAMPAIGN_STATUS).default("draft"),
  source_type: z.enum(["planning_assumption", "user_created", "simulated_scenario"]).default("user_created"),
  notes: optText,
}).refine((c) => !c.start_date || !c.end_date || c.end_date >= c.start_date, { message: "End date must be on or after start date", path: ["end_date"] });

export const campaignPatch = z.object({
  name: z.string().trim().min(2).max(120), channel: optText, description: optText, objective: optText, audience: optText,
  owner: optText, budget: money, target_registrations: optInt, target_attendees: optInt, start_date: optDate, end_date: optDate,
  status: z.enum(CAMPAIGN_STATUS), notes: optText,
}).partial().strict();

export const taskCreate = z.object({
  title: z.string().trim().min(2).max(200), description: optText,
  campaign_id: z.preprocess(blank, z.string().uuid().nullable().optional()),
  owner: optText, priority: z.enum(PRIORITY).default("medium"), status: z.enum(TASK_STATUS).default("todo"), due_date: optDate,
});
export const taskPatch = taskCreate.partial().strict();

export const targetInput = z.object({
  metric: z.string().trim().min(2).max(60), value: z.coerce.number().min(0),
  effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), campaign_id: z.preprocess(blank, z.string().uuid().nullable().optional()), note: optText,
});

export const settingsInput = z.object({
  event_name: z.string().trim().min(1).max(120), reporting_from: optDate, reporting_to: optDate,
  budget_alert_pct: z.coerce.number().min(0.1).max(1.5), cac_alert_inr: z.preprocess((v) => (blank(v) === null ? null : Number(v)), z.number().min(0).nullable()),
  cac_relative_multiple: z.coerce.number().min(1).max(10),
  min_attendance_conversion: z.preprocess((v) => (blank(v) === null ? null : Number(v)), z.number().min(0).max(1).nullable()),
  total_budget_limit: z.preprocess((v) => (blank(v) === null ? null : Number(v)), z.number().min(0).nullable()),
  ai_provider: z.preprocess(blank, z.enum(["gemini", "openrouter"]).nullable().optional()),
});

/** Payloads the AI may PROPOSE; executed only by /api/actions/confirm after an explicit click. */
export const confirmPayload = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("create_task"), task: taskCreate }),
  z.object({ kind: z.literal("update_campaign"), campaign_id: z.string().uuid(),
    patch: campaignPatch.pick({ budget: true, target_registrations: true, target_attendees: true, owner: true, status: true }).strict() }),
]);
