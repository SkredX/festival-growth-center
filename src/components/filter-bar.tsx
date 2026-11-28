import type { Dataset } from "@/types";
import { SOURCE_LABEL } from "@/lib/utils/format";

type SP = Record<string, string | string[] | undefined>;
const v = (x: string | string[] | undefined) => (Array.isArray(x) ? x[0] : x) ?? "";

/** Plain GET form: filters live in the URL, so every KPI/chart server-renders from the same filters. */
export function FilterBar({ ds, sp, action, withSearch }: { ds: Dataset; sp: SP; action: string; withSearch?: boolean }) {
  const channels = [...new Set(ds.campaigns.map((c) => c.channel).filter(Boolean))] as string[];
  const segments = [...new Set(ds.people.map((p) => p.segment).filter(Boolean))] as string[];
  return (
    <form action={action} method="get" className="card mb-4 flex flex-wrap items-end gap-3 p-3">
      <div><label className="label">From</label><input type="date" name="from" defaultValue={v(sp.from)} className="input" /></div>
      <div><label className="label">To (reporting date)</label><input type="date" name="to" defaultValue={v(sp.to)} className="input" /></div>
      <div><label className="label">Campaign</label>
        <select name="campaign" defaultValue={v(sp.campaign)} className="input"><option value="">All</option>{ds.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      <div><label className="label">Channel</label>
        <select name="channel" defaultValue={v(sp.channel)} className="input"><option value="">All</option>{channels.map((c) => <option key={c}>{c}</option>)}</select></div>
      <div><label className="label">Audience segment</label>
        <select name="segment" defaultValue={v(sp.segment)} className="input"><option value="">All</option>{segments.map((c) => <option key={c}>{c}</option>)}</select></div>
      <div><label className="label">Data source</label>
        <select name="source" defaultValue={v(sp.source)} className="input"><option value="">All</option>{Object.entries(SOURCE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      {withSearch && <div><label className="label">Search</label><input name="q" defaultValue={v(sp.q)} placeholder="person, registration, campaign" className="input" /></div>}
      <button className="btn">Apply</button><a href={action} className="btn-ghost">Reset</a>
    </form>
  );
}
