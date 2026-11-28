import { getDataset, filtersFrom } from "@/lib/page-data";
import { computeOverview, forecastRegistrations, funnelTransitions, largestDropoff } from "@/lib/analytics/engine";
import { Badge, Card, Kpi, NoHistoryNotice, PageHeader, SetupNotice, Empty } from "@/components/ui";
import { FilterBar } from "@/components/filter-bar";
import { BarCard, Donut, TrendChart } from "@/components/charts";
import { inr, int, pct } from "@/lib/utils/format";

export default async function Overview({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const r = await getDataset();
  if (!r.ds) return <SetupNotice message={r.error} />;
  const o = computeOverview(r.ds, filtersFrom(sp)); const k = o.kpis;
  const trans = funnelTransitions(o.funnel); const worst = largestDropoff(o.funnel);
  const fc = forecastRegistrations(o.trends, 14);
  const withActuals = o.campaigns.filter((c) => c.hasActuals);
  return (
    <>
      <PageHeader title="Overview" subtitle={`Reporting as of ${o.asOf.slice(0, 10)}${o.from ? ` · from ${o.from.slice(0, 10)}` : ""} · north-star: unique verified external attendees`} />
      {!o.hasActuals && <NoHistoryNotice />}
      <FilterBar ds={r.ds} sp={sp} action="/overview" />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="Identified external people" value={int(k.identifiedExternal)} sub="distinct person_id" />
        <Kpi label="Registrations" value={int(k.registrations)} sub="external, unique registration_id" />
        <Kpi label="Confirmed registrations" value={int(k.confirmed)} sub="latest status at reporting date" />
        <Kpi label="Verified external attendees" value={int(k.verifiedAttendees)} sub="admitted + verified, distinct people" tone="good" />
        <Kpi label="Attendance conversion" value={pct(k.attendanceConversion)} sub="verified ÷ confirmed registrants" />
        <Kpi label="Registration conversion" value={pct(k.registrationConversion)} sub="completed ÷ registration records" />
        <Kpi label="Marketing expenditure" value={inr(k.spend)} sub={`net · ${inr(k.unattributedSpend)} unattributed`} />
        <Kpi label="Cost per verified attendee" value={inr(k.costPerVerified)} sub="total net spend ÷ verified" />
        <Kpi label="Target achievement" value={pct(k.targetAchievement)} sub={k.attendeeTarget ? `target ${int(k.attendeeTarget)} (effective version)` : "no target in effect"} />
        <Kpi label="Remaining budget" value={inr(k.remainingBudget)} sub={`of ${inr(k.totalBudget)}`} tone={k.remainingBudget < 0 ? "warn" : undefined} />
      </div>

      <div id="alerts" className="mb-4">
        <Card title="Alerts" note="Generated from current data and thresholds in Settings; none are placeholders.">
          {o.alerts.length === 0 ? <Empty>No active alerts.</Empty> : (
            <ul className="space-y-2">{o.alerts.map((a) => (
              <li key={a.id} className="flex items-start gap-2 text-sm">
                <Badge tone={a.severity === "critical" ? "red" : a.severity === "warning" ? "amber" : "blue"}>{a.severity}</Badge>
                <div><div className="font-medium">{a.title}</div><div className="text-xs text-slate-500">{a.detail}</div></div>
              </li>))}</ul>)}
        </Card>
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-5">
        <Card title="Growth funnel" note="Stages use different units — only same-unit ratios are true conversions." className="lg:col-span-3">
          <div className="space-y-1.5">
            {o.funnel.map((s, i) => {
              const max = Math.max(...o.funnel.map((x) => x.value), 1); const t = i > 0 ? trans[i - 1] : null;
              return (
                <div key={s.key}>
                  {t && <div className="pl-1 text-[11px] text-slate-400">↓ {t.ratio === null ? "n/a" : pct(t.ratio)} {t.comparable ? "" : "· cross-unit, indicative"}</div>}
                  <div className="flex items-center gap-2">
                    <div className="w-40 shrink-0 text-xs text-slate-600">{s.label}</div>
                    <div className="h-5 flex-1 rounded bg-slate-100"><div className={`h-5 rounded ${s.unit === "events" ? "bg-slate-400" : "bg-brand-600"}`} style={{ width: `${Math.max(1, (s.value / max) * 100)}%` }} /></div>
                    <div className="w-20 text-right text-xs font-medium">{int(s.value)}</div>
                  </div>
                  <div className="pl-[10.5rem] text-[10px] text-slate-400">{s.unit === "events" ? "anonymous events · " : ""}{s.note}</div>
                </div>);
            })}
          </div>
          <p className="mt-3 text-xs text-slate-500">{worst ? `Largest comparable drop-off: ${worst.from} → ${worst.to} (${pct(worst.dropOff)}).` : "Not enough data to determine a drop-off."} {o.reachNote}</p>
        </Card>
        <Card title="Registration status" note="Latest status per registration" className="lg:col-span-2">
          {o.statusDistribution.length ? <Donut data={o.statusDistribution.map((s) => ({ name: s.status, value: s.count }))} /> : <Empty>No registrations in scope.</Empty>}
        </Card>
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card title="Daily registrations and verified attendance" note={fc.estimate !== null ? `Estimate: ~${int(fc.estimate)} cumulative registrations in 14 days (${fc.assumptions.join("; ")}).` : fc.warning ?? ""}>
          {o.trends.length ? <TrendChart data={o.trends} lines={[{ key: "registrations", label: "Registrations" }, { key: "verified", label: "Verified attendees" }]} /> : <Empty>No trend data.</Empty>}
        </Card>
        <Card title="Campaign attendee contribution" note="Verified attendees by first-touch campaign">
          {withActuals.length ? <BarCard data={withActuals} xKey="name" bars={[{ key: "verified", label: "Verified" }, { key: "registrations", label: "Registrations" }]} /> : <Empty>No campaigns with historical actuals.</Empty>}
        </Card>
        <Card title="Campaign acquisition cost (CAC)" note="Campaign spend ÷ verified attendees; blank when none">
          {withActuals.some((c) => c.cac !== null) ? <BarCard data={withActuals.filter((c) => c.cac !== null)} xKey="name" bars={[{ key: "cac", label: "CAC" }]} format="inr" /> : <Empty>No campaign has a computable CAC.</Empty>}
        </Card>
        <Card title="Budget utilisation" note="Spend vs budget per campaign">
          {o.campaigns.some((c) => c.budget > 0) ? <BarCard data={o.campaigns.filter((c) => c.budget > 0)} xKey="name" bars={[{ key: "budget", label: "Budget" }, { key: "spend", label: "Spend" }]} format="inr" /> : <Empty>No budgets set.</Empty>}
        </Card>
      </div>
      <p className="text-xs text-slate-400">Ledger rows excluded: {o.excludedLedger.draft_quote} draft quotes, {o.excludedLedger.duplicate_import} duplicate import copies.</p>
    </>
  );
}
