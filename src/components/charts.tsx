"use client";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const COLORS = ["#2563eb", "#0ea5e9", "#6366f1", "#14b8a6", "#f59e0b", "#94a3b8", "#ef4444"];
const axis = { fontSize: 11, fill: "#64748b" };

export function TrendChart({ data, lines }: { data: Record<string, any>[]; lines: { key: string; label: string }[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={data} margin={{ left: -12, right: 8, top: 4 }}>
        <CartesianGrid stroke="#e2e8f0" vertical={false} />
        <XAxis dataKey="date" tick={axis} minTickGap={24} /><YAxis tick={axis} allowDecimals={false} /><Tooltip /><Legend wrapperStyle={{ fontSize: 12 }} />
        {lines.map((l, i) => <Line key={l.key} type="monotone" dataKey={l.key} name={l.label} stroke={COLORS[i]} dot={false} strokeWidth={2} />)}
      </LineChart>
    </ResponsiveContainer>
  );
}
export function BarCard({ data, xKey, bars, horizontal, height = 240, format }: { data: Record<string, any>[]; xKey: string; bars: { key: string; label: string }[]; horizontal?: boolean; height?: number; format?: "inr" | "pct" }) {
  const fmt = (v: any) => (format === "inr" ? `₹${Math.round(Number(v)).toLocaleString("en-IN")}` : format === "pct" ? `${(Number(v) * 100).toFixed(0)}%` : Number(v).toLocaleString("en-IN"));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ left: horizontal ? 60 : -8, right: 8, top: 4 }}>
        <CartesianGrid stroke="#e2e8f0" horizontal={!horizontal} vertical={Boolean(horizontal)} />
        {horizontal ? <><XAxis type="number" tick={axis} tickFormatter={fmt} /><YAxis type="category" dataKey={xKey} tick={axis} width={110} /></>
          : <><XAxis dataKey={xKey} tick={axis} interval={0} /><YAxis tick={axis} tickFormatter={fmt} /></>}
        <Tooltip formatter={(v) => fmt(v)} />{bars.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
        {bars.map((b, i) => <Bar key={b.key} dataKey={b.key} name={b.label} fill={COLORS[i]} radius={[2, 2, 0, 0]} />)}
      </BarChart>
    </ResponsiveContainer>
  );
}
export function Donut({ data }: { data: { name: string; value: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} paddingAngle={2}>{data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie>
        <Tooltip /><Legend wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}
