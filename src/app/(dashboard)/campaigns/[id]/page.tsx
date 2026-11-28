import Link from "next/link";
import { notFound } from "next/navigation";
import { getDataset, filtersFrom } from "@/lib/page-data";
import { computeOverview, funnelTransitions } from "@/lib/analytics/engine";
import { createClient } from "@/lib/supabase/server";
import { Badge, Card, Kpi, PageHeader, SetupNotice, SourceBadge, Empty } from "@/components/ui";
import { CampaignForm } from "@/components/campaign-form";
import { StatusControls } from "@/components/campaign-controls";
import { TrendChart } from "@/components/charts";
import { updateCampaignForm } from "@/app/actions";
import { dateLabel, inr, int, pct } from "@/lib/utils/format";

export default async function CampaignDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params; const sp = await searchParams; const r = await getDataset();
  if (!r.ds) return <SetupNotice message={r.error} />;
  const c = r.ds.campaigns.find((x) => x.id === id); if (!c) notFound();
  const f = { ...filtersFrom(sp), campaignId: id, channel: undefined, sourceType: undefined };
  const o = computeOverview(r.ds, f); const p = o.campaigns.find((x) => x.id === id)!;
  const tasks = r.ds.tasks.filter((t) => t.campaign_id === id);
  const sb = await createClient();
  const { data: log } = await sb.from("activity_log").select("*").eq("entity_type", "campaign").eq("entity_id", id).order("created_at", { ascending: false }).limit(25);
  const trans = funnelTransitions(o.funnel);
  return (
    <>
      <PageHeader title={c.name} subtitle={c.objective ?? undefined} actions={<StatusControls id={id} status={c.status} />} />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs"><SourceBadge type={c.source_type} /><Badge>{c.status}</Badge><Badge tone="blue">{c.channel ?? "no channel"}</Badge><span className="text-slate-500">Owner: {c.owner ?? "unassigned"} · Audience: {c.audience ?? "—"} · {dateLabel(c.start_date)} → {dateLabel(c.end_date)}</span><Link href="/campaigns" className="ml-auto text-brand-600">← All campaigns</Link></div>
      {!p.hasActuals && <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">This is a <b>{c.source_type.replace("_", " ")}</b>: it has no historical actuals, so performance metrics are not shown as results.</div>}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-6">
        <Kpi label="Budget" value={inr(p.budget)} /><Kpi label="Spend (net)" value={p.hasActuals ? inr(p.spend) : "—"} sub={p.hasActuals ? `${pct(p.budgetUtilisation, 0)} used` : undefined} />
        <Kpi label="Registrations" value={p.hasActuals ? int(p.registrations) : "—"} sub={p.targetRegistrations ? `target ${int(p.targetRegistrations)}` : undefined} />
        <Kpi label="Confirmed" value={p.hasActuals ? int(p.confirmed) : "—"} /><Kpi label="Verified attendees" value={p.hasActuals ? int(p.verified) : "—"} sub={p.targetAttendees ? `target ${int(p.targetAttendees)} · ${pct(p.attendeeTargetPct, 0)}` : undefined} />
        <Kpi label="CAC" value={p.hasActuals ? inr(p.cac) : "—"} />
      </div>
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card title="Funnel performance" note="Same unit rules as the overview">
          <ul className="space-y-1 text-sm">{o.funnel.map((s, i) => <li key={s.key} className="flex justify-between"><span>{s.label}{i > 0 && <span className="ml-2 text-xs text-slate-400">{trans[i - 1].ratio === null ? "" : pct(trans[i - 1].ratio)}{trans[i - 1].comparable ? "" : " (indicative)"}</span>}</span><b>{int(s.value)}</b></li>)}</ul>
        </Card>
        <Card title="Trend">{o.trends.length ? <TrendChart data={o.trends} lines={[{ key: "registrations", label: "Registrations" }, { key: "verified", label: "Verified" }]} /> : <Empty>No trend data for this campaign.</Empty>}</Card>
      </div>
      <Card title="Edit campaign" className="mb-4"><CampaignForm action={updateCampaignForm.bind(null, id)} campaign={c} owners={r.ds.teamMembers.map((t) => t.name)} /></Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={`Related tasks (${tasks.length})`}>
          {tasks.length ? <ul className="space-y-1.5 text-sm">{tasks.map((t) => <li key={t.id} className="flex justify-between gap-2"><span>{t.title}</span><span className="flex gap-1"><Badge>{t.status.replace("_", " ")}</Badge><Badge tone={t.priority === "urgent" || t.priority === "high" ? "red" : "slate"}>{t.priority}</Badge></span></li>)}</ul> : <Empty>No tasks yet.</Empty>}
          <Link href="/execution" className="mt-2 inline-block text-xs text-brand-600">Open Execution →</Link>
        </Card>
        <Card title="Activity history">
          {log?.length ? <ul className="space-y-1.5 text-xs text-slate-600">{log.map((l: any) => <li key={l.id}><b>{l.action}</b>{l.field ? ` ${l.field}: ${l.old_value ?? "—"} → ${l.new_value ?? "—"}` : l.new_value ? ` ${l.new_value}` : ""}<span className="text-slate-400"> · {l.actor} · {dateLabel(l.created_at)}</span></li>)}</ul> : <Empty>No recorded changes.</Empty>}
        </Card>
      </div>
    </>
  );
}
