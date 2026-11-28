"use client";
import { useActionState } from "react";
import { addTargetAction, addTeamMemberAction, saveSettingsAction, toggleTeamMemberAction, type ActionResult } from "@/app/actions";
import { Card } from "@/components/ui";
import type { Settings, TargetVersion, TeamMember } from "@/types";

function Msg({ s }: { s: ActionResult | null }) { return s ? (s.ok ? <span className="text-sm text-emerald-600">Saved.</span> : <span className="text-sm text-red-600">{s.error}</span>) : null; }

export function SettingsForms({ settings: s, targets, campaigns, team, aiDefault }: { settings: Settings; targets: TargetVersion[]; campaigns: { id: string; name: string }[]; team: TeamMember[]; aiDefault: string }) {
  const [gs, gAction, gp] = useActionState<ActionResult | null, FormData>(saveSettingsAction, null);
  const [ts, tAction, tp] = useActionState<ActionResult | null, FormData>(addTargetAction, null);
  const [ms, mAction, mp] = useActionState<ActionResult | null, FormData>(addTeamMemberAction, null);
  const th = s.thresholds;
  return (
    <div className="space-y-4">
      <Card title="Event, reporting window, thresholds and AI provider">
        <form action={gAction} className="grid gap-3 md:grid-cols-3">
          <div><label className="label">Event name</label><input name="event_name" defaultValue={s.event_name} className="input" required /></div>
          <div><label className="label">Reporting from</label><input name="reporting_from" type="date" defaultValue={s.reporting_from ?? ""} className="input" /></div>
          <div><label className="label">Reporting to</label><input name="reporting_to" type="date" defaultValue={s.reporting_to ?? ""} className="input" /></div>
          <div><label className="label">Budget alert at (share of budget, e.g. 0.9)</label><input name="budget_alert_pct" type="number" step="0.01" defaultValue={th.budget_alert_pct} className="input" /></div>
          <div><label className="label">CAC ceiling ₹ (blank = off)</label><input name="cac_alert_inr" type="number" step="1" defaultValue={th.cac_alert_inr ?? ""} className="input" /></div>
          <div><label className="label">Relative CAC alert (× overall cost/attendee)</label><input name="cac_relative_multiple" type="number" step="0.1" defaultValue={th.cac_relative_multiple} className="input" /></div>
          <div><label className="label">Min attendance conversion (0–1, blank = off)</label><input name="min_attendance_conversion" type="number" step="0.01" defaultValue={th.min_attendance_conversion ?? ""} className="input" /></div>
          <div><label className="label">Festival-wide budget limit ₹ (blank = sum of campaign budgets)</label><input name="total_budget_limit" type="number" step="1" defaultValue={th.total_budget_limit ?? ""} className="input" /></div>
          <div><label className="label">AI provider</label><select name="ai_provider" defaultValue={s.ai_provider ?? ""} className="input"><option value="">Server default ({aiDefault})</option><option value="gemini">Gemini</option><option value="openrouter">OpenRouter</option></select></div>
          <div className="flex items-center gap-3 md:col-span-3"><button className="btn" disabled={gp}>Save settings</button><Msg s={gs} /></div>
        </form>
      </Card>
      <Card title="Growth targets (effective-dated)" note="The version effective at the reporting date is applied, not simply the latest.">
        <table className="mb-3 w-full text-sm"><thead><tr><th className="th">Metric</th><th className="th">Value</th><th className="th">Effective from</th><th className="th">Scope</th><th className="th">Origin</th></tr></thead><tbody className="divide-y divide-slate-100">
          {targets.map((t) => <tr key={t.id}><td className="td">{t.metric}</td><td className="td">{t.value}</td><td className="td">{t.effective_from}</td><td className="td">{campaigns.find((c) => c.id === t.campaign_id)?.name ?? "Festival-wide"}</td><td className="td">{t.source_type}</td></tr>)}
          {!targets.length && <tr><td className="td text-slate-400" colSpan={5}>No targets yet.</td></tr>}</tbody></table>
        <form action={tAction} className="grid gap-3 md:grid-cols-5">
          <div><label className="label">Metric</label><select name="metric" className="input"><option value="verified_attendees">verified_attendees</option><option value="registrations">registrations</option></select></div>
          <div><label className="label">Value</label><input name="value" type="number" min={0} required className="input" /></div>
          <div><label className="label">Effective from</label><input name="effective_from" type="date" required className="input" /></div>
          <div><label className="label">Campaign</label><select name="campaign_id" className="input"><option value="">Festival-wide</option>{campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div className="flex items-end gap-2"><button className="btn" disabled={tp}>Add version</button><Msg s={ts} /></div>
        </form>
      </Card>
      <Card title="Team members">
        <ul className="mb-3 divide-y divide-slate-100 text-sm">{team.map((m) => <li key={m.id} className="flex items-center justify-between py-1.5"><span>{m.name} <span className="text-xs text-slate-400">{m.role ?? ""} {m.email ?? ""}</span></span><button className="text-xs text-brand-600" onClick={() => toggleTeamMemberAction(m.id, !m.active_status)}>{m.active_status ? "Deactivate" : "Activate"}</button></li>)}{!team.length && <li className="py-1.5 text-slate-400">No team members yet.</li>}</ul>
        <form action={mAction} className="grid gap-3 md:grid-cols-4"><div><label className="label">Name</label><input name="name" required className="input" /></div><div><label className="label">Email</label><input name="email" type="email" className="input" /></div><div><label className="label">Role</label><input name="role" className="input" /></div><div className="flex items-end gap-2"><button className="btn" disabled={mp}>Add</button><Msg s={ms} /></div></form>
      </Card>
    </div>
  );
}
