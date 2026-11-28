import { getDataset, filtersFrom } from "@/lib/page-data";
import { computeAudience, computeOverview } from "@/lib/analytics/engine";
import { Badge, Card, Empty, NoHistoryNotice, PageHeader, SetupNotice } from "@/components/ui";
import { FilterBar } from "@/components/filter-bar";
import { BarCard, Donut, TrendChart } from "@/components/charts";
import { dateLabel } from "@/lib/utils/format";

export default async function Audience({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const r = await getDataset();
  if (!r.ds) return <SetupNotice message={r.error} />;
  const f = filtersFrom(sp); const a = computeAudience(r.ds, f, f.q ?? ""); const o = computeOverview(r.ds, f);
  return (
    <>
      <PageHeader title="Audience & registrations" subtitle="Identity = person_id. Email and phone are never loaded into this view." />
      {!r.ds.hasHistoricalData && <NoHistoryNotice />}
      <FilterBar ds={r.ds} sp={sp} action="/audience" withSearch />
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Card title="External vs internal people"><Donut data={a.peopleByType} /></Card>
        <Card title="Registration status" note={`Latest status as of ${a.asOf.slice(0, 10)}`}>{a.statusDistribution.length ? <Donut data={a.statusDistribution} /> : <Empty>No registrations.</Empty>}</Card>
        <Card title="Acquisition source (external)">{a.acquisitionSources.length ? <BarCard data={a.acquisitionSources} xKey="name" bars={[{ key: "value", label: "People" }]} horizontal height={220} /> : <Empty>None.</Empty>}</Card>
        <Card title="Campaign-wise registrations">{a.campaignContribution.length ? <BarCard data={a.campaignContribution} xKey="name" bars={[{ key: "value", label: "Registrations" }]} horizontal height={220} /> : <Empty>None.</Empty>}</Card>
        <Card title="Audience segments (external)">{a.segments.length ? <BarCard data={a.segments} xKey="name" bars={[{ key: "value", label: "People" }]} horizontal height={220} /> : <Empty>None.</Empty>}</Card>
        <Card title="Engagement activity">{a.engagement.length ? <BarCard data={a.engagement} xKey="name" bars={[{ key: "value", label: "Events" }]} horizontal height={220} /> : <Empty>None.</Empty>}</Card>
      </div>
      <Card title="Registration trend" className="mb-4">{o.trends.length ? <TrendChart data={o.trends} lines={[{ key: "registrations", label: "Registrations" }]} /> : <Empty>No data.</Empty>}</Card>
      <Card title={`Registration records (${a.totalRecords}${a.totalRecords > 300 ? ", showing 300" : ""})`} className="overflow-x-auto p-0">
        <table className="w-full min-w-[600px]"><thead className="border-b"><tr>{["Registration", "Person", "Campaign", "Status", "Created"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">
          {a.records.map((x) => <tr key={x.registration_id}><td className="td">{x.registration_id}</td><td className="td">{x.person_id}</td><td className="td">{x.campaign}</td><td className="td"><Badge tone={x.status === "confirmed" ? "green" : x.status === "cancelled" ? "red" : "slate"}>{x.status}</Badge></td><td className="td">{dateLabel(x.created_at)}</td></tr>)}
          {!a.records.length && <tr><td className="td text-slate-400" colSpan={5}>No records.</td></tr>}</tbody></table>
      </Card>
    </>
  );
}
