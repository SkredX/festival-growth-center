"use client";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
import { Send } from "lucide-react";
import { Badge } from "@/components/ui";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { inr, int, pct } from "@/lib/utils/format";

const SUGGESTIONS = ["Which campaign has the highest CAC?", "Which campaign has the most verified attendees?", "Where is the largest funnel drop-off?", "How much marketing budget remains?", "Which campaigns are underperforming and what should we do?", "What is our unique audience reach?"];
const FRIENDLY: Record<string, string> = { get_overview_metrics: "Overview metrics", get_campaign_performance: "Campaign performance", compare_campaigns: "Campaign comparison", get_funnel_metrics: "Funnel metrics", get_budget_status: "Budget status", get_attendance_trend: "Attendance trend", get_registration_status: "Registration status", get_task_status: "Task status", get_campaign_details: "Campaign details", create_task: "Task proposal", update_campaign: "Campaign change proposal" };

export interface ProviderIndicator {
  provider: "gemini" | "openrouter" | "unavailable";
  modelId: string | null;
  fallback: boolean;
  label: string;
}

export function getLatestProviderIndicator(messages: UIMessage[], hasError: boolean, defaultIndicator: ProviderIndicator): ProviderIndicator {
  if (hasError) {
    return { provider: "unavailable", modelId: null, fallback: false, label: "AI service unavailable" };
  }
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "assistant") continue;
    const part = (m.parts ?? []).find((p: any) => p.type === "data-provider" && p.data);
    if (part) return (part as any).data as ProviderIndicator;
  }
  return defaultIndicator;
}

export default function Chat({
  providerReady,
  providerNote,
  defaultIndicator = { provider: "openrouter", modelId: "anthropic/claude-sonnet-4.6", fallback: false, label: "OpenRouter — Primary (anthropic/claude-sonnet-4.6)" },
}: {
  providerReady: boolean;
  providerNote: string;
  defaultIndicator?: ProviderIndicator;
}) {
  const sessionId = useMemo(() => crypto.randomUUID(), []);
  const transport = useMemo(() => new DefaultChatTransport({ api: "/api/chat", body: { sessionId } }), [sessionId]);
  const { messages, sendMessage, status, error } = useChat({ transport });
  const [input, setInput] = useState(""); const end = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, status]);
  const send = (t: string) => { if (t.trim() && !busy) { sendMessage({ text: t }); setInput(""); } };
  const activeIndicator = getLatestProviderIndicator(messages, Boolean(error), providerReady ? defaultIndicator : { provider: "unavailable", modelId: null, fallback: false, label: "AI service unavailable" });

  return (
    <div className="card flex h-[calc(100vh-11rem)] min-h-[480px] flex-col">
      {!providerReady && <div className="border-b border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{providerNote}</div>}
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-1.5 text-xs text-slate-500">
        <span>Active model</span>
        <span className="inline-flex items-center gap-1.5" data-testid="provider-indicator">
          <Badge tone={activeIndicator.provider === "unavailable" ? "red" : activeIndicator.fallback ? "amber" : "green"}>
            {activeIndicator.label}
          </Badge>
          {activeIndicator.modelId && <code className="text-[11px] text-slate-400">{activeIndicator.modelId}</code>}
        </span>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.length === 0 && (
          <div><p className="mb-3 text-sm text-slate-500">Ask about campaigns, budget, funnel and execution. Every number comes from the analytics engine; write actions need your confirmation.</p>
            <div className="flex flex-wrap gap-2">{SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)} className="rounded-full border border-slate-300 px-3 py-1 text-xs text-slate-700 hover:bg-slate-50">{s}</button>)}</div></div>)}
        {messages.map((m) => <Message key={m.id} m={m} />)}
        {busy && <div className="text-xs text-slate-400">Analysing…</div>}
        {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{(() => { try { return JSON.parse(error.message).error; } catch { return error.message || "Request failed."; } })()}</div>}
        <div ref={end} />
      </div>
      <form className="flex gap-2 border-t border-slate-200 p-3" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} className="input" placeholder="Ask the Growth Analyst…" maxLength={1000} />
        <button className="btn" disabled={busy || !input.trim()}><Send size={14} /></button>
      </form>
    </div>
  );
}

function Message({ m }: { m: UIMessage }) {
  const user = m.role === "user";
  return (
    <div className={user ? "flex justify-end" : ""}>
      <div className={user ? "max-w-[80%] rounded-lg bg-brand-600 px-3 py-2 text-sm text-white" : "max-w-full space-y-2 text-sm"}>
        {m.parts.map((p: any, i) => {
          if (p.type === "text") {
            return user ? (
              <p key={i} className="whitespace-pre-wrap">{p.text}</p>
            ) : (
              <MarkdownRenderer key={i} content={p.text} />
            );
          }
          if (typeof p.type === "string" && p.type.startsWith("tool-")) return <ToolPart key={i} name={p.type.slice(5)} part={p} />;
          return null;
        })}
      </div>
    </div>
  );
}

function ToolPart({ name, part }: { name: string; part: any }) {
  if (part.state !== "output-available") return <div className="text-xs text-slate-400">{part.state === "output-error" ? `Tool error: ${FRIENDLY[name] ?? name}` : `Running ${FRIENDLY[name] ?? name}…`}</div>;
  const o = part.output;
  if (o?.error) return <div className="rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">{FRIENDLY[name] ?? name}: {o.error}</div>;
  if (o?.requiresConfirmation) return <Proposal o={o} />;
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs">
      <div className="mb-1 flex items-center gap-2"><Badge tone="blue">Source</Badge><b>{FRIENDLY[name] ?? name}</b>{o?.dataBasis && <span className="text-slate-500">as of {String(o.dataBasis.asOf).slice(0, 10)}{o.dataBasis.historicalDataImported ? "" : " · no historical data imported"}</span>}</div>
      {o?.kpis && <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 md:grid-cols-3"><span>Verified: <b>{int(o.kpis.verifiedAttendees)}</b></span><span>Registrations: <b>{int(o.kpis.registrations)}</b></span><span>Spend: <b>{inr(o.kpis.spend)}</b></span><span>Cost/verified: <b>{inr(o.kpis.costPerVerified)}</b></span><span>Attendance conv.: <b>{pct(o.kpis.attendanceConversion)}</b></span><span>Remaining: <b>{inr(o.kpis.remainingBudget)}</b></span></div>}
      {o?.campaigns && Array.isArray(o.campaigns) && <table className="mt-1 w-full"><thead><tr className="text-left text-slate-500"><th>Campaign</th><th>Spend</th><th>Verified</th><th>CAC</th></tr></thead><tbody>{o.campaigns.slice(0, 8).map((c: any) => <tr key={c.id}><td>{c.name}</td><td>{inr(c.spend)}</td><td>{int(c.verified)}</td><td>{inr(c.cac)}</td></tr>)}</tbody></table>}
      {o?.scenario && <div className="mt-1 rounded bg-violet-50 p-1.5 text-violet-800"><b>Simulated scenario</b> · {o.scenario.campaign}: budget {inr(o.scenario.currentBudget)} → {inr(o.scenario.newBudget)} (spend to date {inr(o.scenario.spendToDate)}){o.scenario.budgetBelowSpend ? " — below spend to date" : ""}</div>}
    </div>
  );
}

function Proposal({ o }: { o: any }) {
  const [state, setState] = useState<"idle" | "saving" | "done" | "dismissed" | string>("idle");
  const confirm = async () => {
    setState("saving");
    const res = await fetch("/api/actions/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o.proposal) });
    const j = await res.json().catch(() => ({}));
    setState(res.ok ? "done" : `error:${j.error ?? "failed"}`);
  };
  const t = o.proposal?.task;
  return (
    <div className="rounded-md border border-brand-500 bg-brand-50 p-3 text-sm">
      <div className="mb-1 flex items-center gap-2"><Badge tone="blue">Awaiting your confirmation</Badge><b>{o.kind === "create_task" ? "Create task" : `Update campaign: ${o.campaign}`}</b></div>
      {t && <dl className="grid grid-cols-2 gap-x-4 text-xs"><dt className="text-slate-500">Title</dt><dd>{t.title}</dd><dt className="text-slate-500">Owner</dt><dd>{t.owner ?? "Unassigned"}</dd><dt className="text-slate-500">Campaign</dt><dd>{t.campaign_name ?? "—"}</dd><dt className="text-slate-500">Priority</dt><dd>{t.priority}</dd><dt className="text-slate-500">Due</dt><dd>{t.due_date ?? "—"}</dd></dl>}
      {o.changes && <table className="w-full text-xs"><thead><tr className="text-left text-slate-500"><th>Field</th><th>Before</th><th>After</th></tr></thead><tbody>{o.changes.map((c: any) => <tr key={c.field}><td>{c.field}</td><td>{String(c.from ?? "—")}</td><td><b>{String(c.to)}</b></td></tr>)}</tbody></table>}
      {o.warnings?.map((w: string, i: number) => <p key={i} className="mt-1 text-xs text-amber-700">⚠ {w}</p>)}
      <div className="mt-2 flex items-center gap-2">
        {state === "idle" || state === "saving" || state.startsWith("error") ? (<><button className="btn" disabled={state === "saving"} onClick={confirm}>{state === "saving" ? "Saving…" : "Confirm"}</button><button className="btn-ghost" onClick={() => setState("dismissed")}>Dismiss</button></>) : null}
        {state === "done" && <span className="text-xs text-emerald-700">Saved. {o.kind === "create_task" ? "It now appears in Execution." : "Dashboards now reflect the change."}</span>}
        {state === "dismissed" && <span className="text-xs text-slate-500">Dismissed. Nothing was saved.</span>}
        {state.startsWith("error") && <span className="text-xs text-red-600">{state.slice(6)}</span>}
      </div>
    </div>
  );
}
