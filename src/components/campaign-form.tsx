"use client";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { ActionResult } from "@/app/actions";
import type { AppCampaign } from "@/types";

export function CampaignForm({ action, campaign, owners, isNew }: { action: (s: unknown, fd: FormData) => Promise<ActionResult>; campaign?: AppCampaign; owners: string[]; isNew?: boolean }) {
  const router = useRouter();
  const [state, run, pending] = useActionState<ActionResult | null, FormData>(action, null);
  useEffect(() => { if (state?.ok && isNew && state.id) router.push(`/campaigns/${state.id}`); }, [state, isNew, router]);
  const f = (k: keyof AppCampaign) => (campaign?.[k] as string | number | null | undefined) ?? "";
  return (
    <form action={run} className="grid gap-3 md:grid-cols-3">
      <div className="md:col-span-2"><label className="label">Name *</label><input name="name" required defaultValue={f("name")} className="input" /></div>
      <div><label className="label">Channel</label><input name="channel" defaultValue={f("channel")} className="input" placeholder="e.g. paid_social" /></div>
      <div><label className="label">Owner</label><input name="owner" list="owners" defaultValue={f("owner")} className="input" /><datalist id="owners">{owners.map((o) => <option key={o} value={o} />)}</datalist></div>
      <div><label className="label">Budget (₹)</label><input name="budget" type="number" min={0} step="1" defaultValue={f("budget")} className="input" /></div>
      <div><label className="label">Status</label><select name="status" defaultValue={campaign?.status ?? "draft"} className="input">{["draft", "active", "paused", "completed", "archived"].map((s) => <option key={s}>{s}</option>)}</select></div>
      <div><label className="label">Target registrations</label><input name="target_registrations" type="number" min={0} defaultValue={f("target_registrations")} className="input" /></div>
      <div><label className="label">Target verified attendees</label><input name="target_attendees" type="number" min={0} defaultValue={f("target_attendees")} className="input" /></div>
      <div><label className="label">Audience</label><input name="audience" defaultValue={f("audience")} className="input" /></div>
      <div><label className="label">Start date</label><input name="start_date" type="date" defaultValue={f("start_date")} className="input" /></div>
      <div><label className="label">End date</label><input name="end_date" type="date" defaultValue={f("end_date")} className="input" /></div>
      {isNew && <div><label className="label">Data type</label><select name="source_type" className="input" defaultValue="planning_assumption"><option value="planning_assumption">Planning assumption</option><option value="user_created">User created</option><option value="simulated_scenario">Simulated scenario</option></select></div>}
      <div className="md:col-span-3"><label className="label">Objective</label><input name="objective" defaultValue={f("objective")} className="input" /></div>
      <div className="md:col-span-3"><label className="label">Description</label><textarea name="description" rows={2} defaultValue={f("description")} className="input" /></div>
      <div className="md:col-span-3"><label className="label">Notes</label><textarea name="notes" rows={2} defaultValue={f("notes")} className="input" /></div>
      <div className="flex items-center gap-3 md:col-span-3">
        <button className="btn" disabled={pending}>{pending ? "Saving…" : isNew ? "Create campaign" : "Save changes"}</button>
        {state && (state.ok ? <span className="text-sm text-emerald-600">Saved.</span> : <span className="text-sm text-red-600">{state.error}</span>)}
      </div>
    </form>
  );
}
