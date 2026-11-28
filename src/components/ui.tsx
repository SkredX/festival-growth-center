import clsx from "clsx";
import { SOURCE_LABEL } from "@/lib/utils/format";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
      <div><h1 className="text-xl font-semibold text-navy-900">{title}</h1>{subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}</div>
      {actions}
    </div>
  );
}
export function Card({ title, note, children, className }: { title?: string; note?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={clsx("card p-4", className)}>
      {title && <div className="mb-3"><h2 className="text-sm font-semibold text-slate-800">{title}</h2>{note && <p className="text-xs text-slate-500">{note}</p>}</div>}
      {children}
    </section>
  );
}
export function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "warn" | "good" }) {
  return (
    <div className="card p-3">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={clsx("mt-1 text-xl font-semibold", tone === "warn" ? "text-amber-600" : tone === "good" ? "text-emerald-600" : "text-navy-900")}>{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>}
    </div>
  );
}
export function Badge({ children, tone = "slate" }: { children: React.ReactNode; tone?: "slate" | "blue" | "green" | "amber" | "red" | "purple" }) {
  const t = { slate: "bg-slate-100 text-slate-700", blue: "bg-brand-100 text-brand-700", green: "bg-emerald-100 text-emerald-700", amber: "bg-amber-100 text-amber-800", red: "bg-red-100 text-red-700", purple: "bg-violet-100 text-violet-700" }[tone];
  return <span className={clsx("inline-block rounded px-1.5 py-0.5 text-[11px] font-medium", t)}>{children}</span>;
}
export function SourceBadge({ type }: { type: string }) {
  const tone = type === "historical_actual" ? "green" : type === "simulated_scenario" ? "purple" : type === "planning_assumption" ? "amber" : "blue";
  return <Badge tone={tone}>{SOURCE_LABEL[type] ?? type}</Badge>;
}
export function SetupNotice({ message }: { message: string }) {
  return <div className="card border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"><b>Configuration needed.</b> {message}</div>;
}
export function NoHistoryNotice() {
  return (
    <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <b>No historical workbook data is imported.</b> All historical metrics show zero rather than invented values. Place <code>Attendee Dataset.xlsx</code> in <code>data/source/</code>, then run <code>npm run data:parse</code> and <code>npm run data:import</code>.
    </div>
  );
}
export function Empty({ children }: { children: React.ReactNode }) { return <p className="py-6 text-center text-sm text-slate-400">{children}</p>; }
