"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { campaignCreate, campaignPatch, settingsInput, targetInput, taskCreate, taskPatch } from "@/lib/validations";

export type ActionResult = { ok: true; id?: string } | { ok: false; error: string };
const fail = (e: unknown): ActionResult => ({ ok: false, error: e instanceof Error ? e.message : "Something went wrong" });
const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string"));

async function ctx() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new Error("Not signed in");
  return { sb, actor: user.email ?? user.id };
}
const refresh = () => revalidatePath("/", "layout");
const zerr = (r: { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  r.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");

// ---------- auth ----------
export async function signInAction(_: unknown, fd: FormData): Promise<ActionResult> {
  try {
    const sb = await createClient();
    const mode = String(fd.get("mode"));
    const email = String(fd.get("email") ?? ""); const password = String(fd.get("password") ?? "");
    if (!email || password.length < 8) return { ok: false, error: "Enter an email and a password of at least 8 characters." };
    if (mode === "signup") {
      if (process.env.NEXT_PUBLIC_ALLOW_SIGNUP !== "true") return { ok: false, error: "Sign-up is disabled. Ask an admin to create your account." };
      const { error } = await sb.auth.signUp({ email, password }); if (error) return { ok: false, error: error.message };
      return { ok: false, error: "Account created. If email confirmation is enabled, confirm your email, then sign in." };
    }
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) return { ok: false, error: error.message };
  } catch (e) { return fail(e); }
  redirect("/overview");
}
export async function signOutAction() { const sb = await createClient(); await sb.auth.signOut(); redirect("/login"); }

// ---------- campaigns ----------
export async function createCampaignAction(_: unknown, fd: FormData): Promise<ActionResult> {
  try {
    const p = campaignCreate.safeParse(form(fd)); if (!p.success) return { ok: false, error: zerr(p) };
    const { sb, actor } = await ctx();
    const { data, error } = await sb.rpc("create_campaign", { p: p.data, p_actor: actor }); if (error) throw error;
    refresh(); return { ok: true, id: (data as any).id };
  } catch (e) { return fail(e); }
}
export async function updateCampaignAction(id: string, patch: Record<string, unknown>): Promise<ActionResult> {
  try {
    const p = campaignPatch.safeParse(patch); if (!p.success) return { ok: false, error: zerr(p) };
    const { sb, actor } = await ctx();
    const { error } = await sb.rpc("apply_campaign_update", { p_id: id, p_patch: p.data, p_actor: actor }); if (error) throw error;
    refresh(); return { ok: true };
  } catch (e) { return fail(e); }
}
export async function updateCampaignForm(id: string, _: unknown, fd: FormData): Promise<ActionResult> {
  return updateCampaignAction(id, form(fd));
}

// ---------- tasks ----------
export async function createTaskAction(_: unknown, fd: FormData): Promise<ActionResult> {
  try {
    const p = taskCreate.safeParse(form(fd)); if (!p.success) return { ok: false, error: zerr(p) };
    const { sb, actor } = await ctx();
    const { data, error } = await sb.rpc("create_task", { p: p.data, p_actor: actor }); if (error) throw error;
    refresh(); return { ok: true, id: (data as any).id };
  } catch (e) { return fail(e); }
}
export async function updateTaskAction(id: string, patch: Record<string, unknown>): Promise<ActionResult> {
  try {
    const p = taskPatch.safeParse(patch); if (!p.success) return { ok: false, error: zerr(p) };
    const { sb, actor } = await ctx();
    const { error } = await sb.rpc("apply_task_update", { p_id: id, p_patch: p.data, p_actor: actor }); if (error) throw error;
    refresh(); return { ok: true };
  } catch (e) { return fail(e); }
}
export async function updateTaskForm(id: string, _: unknown, fd: FormData): Promise<ActionResult> { return updateTaskAction(id, form(fd)); }
export async function deleteTaskAction(id: string): Promise<ActionResult> {
  try {
    const { sb, actor } = await ctx();
    const { error } = await sb.from("tasks").delete().eq("id", id); if (error) throw error;
    await sb.from("activity_log").insert({ entity_type: "task", entity_id: id, action: "deleted", actor });
    refresh(); return { ok: true };
  } catch (e) { return fail(e); }
}
export async function addTaskCommentAction(taskId: string, body: string): Promise<ActionResult> {
  try {
    if (!body.trim()) return { ok: false, error: "Comment is empty" };
    const { sb, actor } = await ctx();
    const { error } = await sb.from("task_comments").insert({ task_id: taskId, body: body.trim().slice(0, 2000), author: actor }); if (error) throw error;
    refresh(); return { ok: true };
  } catch (e) { return fail(e); }
}

// ---------- targets, settings, team ----------
export async function addTargetAction(_: unknown, fd: FormData): Promise<ActionResult> {
  try {
    const p = targetInput.safeParse(form(fd)); if (!p.success) return { ok: false, error: zerr(p) };
    const { sb, actor } = await ctx();
    const { error } = await sb.rpc("add_target_version", { p_metric: p.data.metric, p_value: p.data.value, p_effective: p.data.effective_from,
      p_campaign: p.data.campaign_id ?? null, p_note: p.data.note ?? null, p_actor: actor }); if (error) throw error;
    refresh(); return { ok: true };
  } catch (e) { return fail(e); }
}
export async function saveSettingsAction(_: unknown, fd: FormData): Promise<ActionResult> {
  try {
    const p = settingsInput.safeParse(form(fd)); if (!p.success) return { ok: false, error: zerr(p) };
    const { sb, actor } = await ctx();
    const d = p.data;
    const general = { event_name: d.event_name, reporting_from: d.reporting_from ?? null, reporting_to: d.reporting_to ?? null, ai_provider: d.ai_provider ?? null };
    const thresholds = { budget_alert_pct: d.budget_alert_pct, cac_alert_inr: d.cac_alert_inr, cac_relative_multiple: d.cac_relative_multiple,
      min_attendance_conversion: d.min_attendance_conversion, total_budget_limit: d.total_budget_limit };
    const { error } = await sb.from("app_settings").upsert([{ key: "general", value: general, updated_at: new Date().toISOString() }, { key: "thresholds", value: thresholds, updated_at: new Date().toISOString() }]);
    if (error) throw error;
    await sb.from("activity_log").insert({ entity_type: "settings", action: "updated", new_value: JSON.stringify({ general, thresholds }), actor });
    refresh(); return { ok: true };
  } catch (e) { return fail(e); }
}
export async function addTeamMemberAction(_: unknown, fd: FormData): Promise<ActionResult> {
  try {
    const name = String(fd.get("name") ?? "").trim(); if (name.length < 2) return { ok: false, error: "Name is required" };
    const { sb } = await ctx();
    const { error } = await sb.from("team_members").insert({ name, email: String(fd.get("email") ?? "") || null, role: String(fd.get("role") ?? "") || null }); if (error) throw error;
    refresh(); return { ok: true };
  } catch (e) { return fail(e); }
}
export async function toggleTeamMemberAction(id: string, active: boolean): Promise<ActionResult> {
  try { const { sb } = await ctx(); const { error } = await sb.from("team_members").update({ active_status: active }).eq("id", id); if (error) throw error; refresh(); return { ok: true }; }
  catch (e) { return fail(e); }
}
