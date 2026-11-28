import Link from "next/link";
import { getDataset, filtersFrom } from "@/lib/page-data";
import { computeOverview, compareCampaigns } from "@/lib/analytics/engine";
import { Badge, Card, PageHeader, SetupNotice, SourceBadge } from "@/components/ui";
import { FilterBar } from "@/components/filter-bar";
import { inr, int, pct } from "@/lib/utils/format";

export default async function Campaigns({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const r = await getDataset();
  if (!r.ds) return <SetupNotice message={r.error} />;
  const o = computeOverview(r.ds, filtersFrom(sp));
  const cmp = (sp.compare ?? "").split(",").filter(Boolean);
  const compared = cmp.length >= 2 ? compareCampaigns(o, cmp) : [];
  return (
    <>
      <PageHeader title="Campaigns" subtitle="Historical actuals and planning assumptions are labelled separately." actions={<Link href="/campaigns/new" className="btn">New campaign</Link>} />
      <FilterBar ds={r.ds} sp={sp} action="/campaigns" />
      <Card className="mb-4 overflow-x-auto p-0">
        <table className="w-full min-w-[900px]"><thead className="border-b border-slate-200"><tr>
          {["Campaign", "Channel", "Owner", "Budget", "Spend", "Registrations", "Verified", "CAC", "Target", "Status", ""].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {o.campaigns.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50">
                <td className="td"><Link href={`/campaigns/${c.id}`} className="font-medium text-brand-700">{c.name}</Link><div><SourceBadge type={c.source_type} /></div></td>
                <td className="td">{c.channel ?? "—"}</td><td className="td">{c.owner ?? "—"}</td><td className="td">{inr(c.budget)}</td>
                <td className="td">{c.hasActuals ? inr(c.spend) : "—"}</td><td className="td">{c.hasActuals ? int(c.registrations) : "—"}</td>
                <td className="td">{c.hasActuals ? int(c.verified) : "—"}</td><td className="td">{c.hasActuals ? inr(c.cac) : "—"}</td>
                <td className="td">{pct(c.attendeeTargetPct, 0)}</td>
                <td className="td"><Badge tone={c.status === "active" ? "green" : c.status === "paused" ? "amber" : "slate"}>{c.status}</Badge></td>
                <td className="td"><Link className="text-xs text-brand-600" href={`/campaigns?${new URLSearchParams({ ...(sp as Record<string, string>), compare: [...new Set([...cmp, c.id])].slice(-3).join(",") })}`}>+ compare</Link></td>
              </tr>))}
            {!o.campaigns.length && <tr><td className="td text-slate-400" colSpan={11}>No campaigns match the filters.</td></tr>}
          </tbody></table>
      </Card>
      {compared.length >= 2 && (
        <Card title="Campaign comparison" note="Same filters and reporting date as above">
          <table className="w-full text-sm"><thead><tr><th className="th">Metric</th>{compared.map((c) => <th key={c.id} className="th">{c.name}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">
            {([["Budget", (c: any) => inr(c.budget)], ["Spend", (c: any) => inr(c.spend)], ["Registrations", (c: any) => int(c.registrations)], ["Confirmed", (c: any) => int(c.confirmed)],
              ["Verified attendees", (c: any) => int(c.verified)], ["Registration → verified", (c: any) => pct(c.conversionToVerified)], ["CAC", (c: any) => inr(c.cac)], ["Budget utilisation", (c: any) => pct(c.budgetUtilisation)]] as const)
              .map(([label, f]) => <tr key={label}><td className="td font-medium">{label}</td>{compared.map((c) => <td key={c.id} className="td">{c.hasActuals ? f(c) : "no actuals"}</td>)}</tr>)}
          </tbody></table>
          <Link href="/campaigns" className="mt-2 inline-block text-xs text-brand-600">Clear comparison</Link>
        </Card>)}
    </>
  );
}
