"use client";
import { useActionState, useMemo, useState, useTransition } from "react";
import { addTaskCommentAction, createTaskAction, deleteTaskAction, updateTaskAction, type ActionResult } from "@/app/actions";
import type { Task, TaskStatus } from "@/types";
import { Badge } from "@/components/ui";
import { dateLabel } from "@/lib/utils/format";

const COLUMNS: { key: TaskStatus; label: string }[] = [{ key: "todo", label: "To Do" }, { key: "in_progress", label: "In Progress" }, { key: "under_review", label: "Under Review" }, { key: "completed", label: "Completed" }];
type Opt = { id: string; name: string };
type Log = { entity_id: string; action: string; field: string | null; old_value: string | null; new_value: string | null; actor: string | null; created_at: string };
type Comment = { task_id: string; body: string; author: string | null; created_at: string };
const today = () => new Date().toISOString().slice(0, 10);

export function TasksBoard({ tasks, campaigns, owners, log, comments }: { tasks: Task[]; campaigns: Opt[]; owners: string[]; log: Log[]; comments: Comment[] }) {
  const [view, setView] = useState<"kanban" | "list">("kanban");
  const [f, setF] = useState({ owner: "", campaign: "", priority: "", overdue: false });
  const [open, setOpen] = useState<string | null>(null); const [creating, setCreating] = useState(false);
  const cname = useMemo(() => new Map(campaigns.map((c) => [c.id, c.name])), [campaigns]);
  const visible = tasks.filter((t) => t.status !== "archived" && (!f.owner || t.owner === f.owner) && (!f.campaign || t.campaign_id === f.campaign) && (!f.priority || t.priority === f.priority) && (!f.overdue || (t.due_date && t.due_date < today() && t.status !== "completed")));
  const selected = tasks.find((t) => t.id === open) ?? null;

  return (
    <div>
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-3">
        <div><label className="label">Owner</label><select className="input" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })}><option value="">All</option>{owners.map((o) => <option key={o}>{o}</option>)}</select></div>
        <div><label className="label">Campaign</label><select className="input" value={f.campaign} onChange={(e) => setF({ ...f, campaign: e.target.value })}><option value="">All</option>{campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div><label className="label">Priority</label><select className="input" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="">All</option>{["low", "medium", "high", "urgent"].map((p) => <option key={p}>{p}</option>)}</select></div>
        <label className="flex items-center gap-1.5 pb-2 text-sm"><input type="checkbox" checked={f.overdue} onChange={(e) => setF({ ...f, overdue: e.target.checked })} />Overdue only</label>
        <div className="ml-auto flex gap-2"><button className="btn-ghost" onClick={() => setView(view === "kanban" ? "list" : "kanban")}>{view === "kanban" ? "List view" : "Kanban view"}</button><button className="btn" onClick={() => setCreating(true)}>New task</button></div>
      </div>

      {view === "kanban" ? (
        <div className="grid gap-3 md:grid-cols-4">
          {COLUMNS.map((col) => { const items = visible.filter((t) => t.status === col.key); return (
            <div key={col.key} className="rounded-lg bg-slate-100 p-2">
              <div className="mb-2 flex justify-between px-1 text-xs font-semibold text-slate-600"><span>{col.label}</span><span>{items.length}</span></div>
              <div className="space-y-2">{items.map((t) => <TaskCard key={t.id} t={t} campaign={cname.get(t.campaign_id ?? "")} onOpen={() => setOpen(t.id)} />)}{!items.length && <p className="py-3 text-center text-xs text-slate-400">Empty</p>}</div>
            </div>); })}
        </div>
      ) : (
        <div className="card overflow-x-auto p-0"><table className="w-full min-w-[800px]"><thead className="border-b"><tr>{["Task", "Campaign", "Owner", "Priority", "Due", "Status"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">
          {visible.map((t) => <tr key={t.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(t.id)}><td className="td font-medium">{t.title}</td><td className="td">{cname.get(t.campaign_id ?? "") ?? "—"}</td><td className="td">{t.owner ?? "—"}</td><td className="td">{t.priority}</td><td className="td">{dateLabel(t.due_date)}</td><td className="td">{t.status.replace("_", " ")}</td></tr>)}
          {!visible.length && <tr><td className="td text-slate-400" colSpan={6}>No tasks match.</td></tr>}</tbody></table></div>
      )}
      {creating && <Modal onClose={() => setCreating(false)} title="New task"><TaskForm campaigns={campaigns} owners={owners} onDone={() => setCreating(false)} /></Modal>}
      {selected && <Modal onClose={() => setOpen(null)} title="Task"><TaskDetail t={selected} campaigns={campaigns} owners={owners} log={log.filter((l) => l.entity_id === selected.id)} comments={comments.filter((c) => c.task_id === selected.id)} onDone={() => setOpen(null)} /></Modal>}
    </div>
  );
}

function TaskCard({ t, campaign, onOpen }: { t: Task; campaign?: string; onOpen: () => void }) {
  const [pending, start] = useTransition(); const overdue = t.due_date && t.due_date < today() && t.status !== "completed";
  const move = (status: TaskStatus) => start(async () => { await updateTaskAction(t.id, { status }); });
  const idx = COLUMNS.findIndex((c) => c.key === t.status);
  return (
    <div className="card p-2.5 text-sm">
      <button onClick={onOpen} className="text-left font-medium text-slate-800 hover:text-brand-700">{t.title}</button>
      <div className="mt-1 flex flex-wrap gap-1"><Badge tone={t.priority === "urgent" || t.priority === "high" ? "red" : t.priority === "medium" ? "amber" : "slate"}>{t.priority}</Badge>{campaign && <Badge tone="blue">{campaign}</Badge>}{overdue && <Badge tone="red">overdue</Badge>}</div>
      <div className="mt-1 text-[11px] text-slate-500">{t.owner ?? "Unassigned"} · due {dateLabel(t.due_date)}</div>
      <div className="mt-2 flex justify-between">
        <button disabled={pending || idx <= 0} onClick={() => move(COLUMNS[idx - 1].key)} className="text-xs text-slate-500 disabled:opacity-30">← back</button>
        <button disabled={pending || idx >= COLUMNS.length - 1} onClick={() => move(COLUMNS[idx + 1].key)} className="text-xs text-brand-600 disabled:opacity-30">{idx === COLUMNS.length - 2 ? "complete" : "next"} →</button>
      </div>
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-navy-950/50 p-4" onClick={onClose}>
      <div className="card mt-10 w-full max-w-xl p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex justify-between"><h2 className="font-semibold">{title}</h2><button onClick={onClose} className="text-slate-400 hover:text-slate-700">✕</button></div>{children}
      </div>
    </div>
  );
}

function Fields({ t, campaigns, owners }: { t?: Task; campaigns: Opt[]; owners: string[] }) {
  return (<>
    <div className="md:col-span-2"><label className="label">Title *</label><input name="title" required defaultValue={t?.title} className="input" /></div>
    <div><label className="label">Owner</label><input name="owner" list="task-owners" defaultValue={t?.owner ?? ""} className="input" /><datalist id="task-owners">{owners.map((o) => <option key={o} value={o} />)}</datalist></div>
    <div><label className="label">Campaign</label><select name="campaign_id" defaultValue={t?.campaign_id ?? ""} className="input"><option value="">None</option>{campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
    <div><label className="label">Priority</label><select name="priority" defaultValue={t?.priority ?? "medium"} className="input">{["low", "medium", "high", "urgent"].map((p) => <option key={p}>{p}</option>)}</select></div>
    <div><label className="label">Status</label><select name="status" defaultValue={t?.status ?? "todo"} className="input">{COLUMNS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}<option value="archived">Archived</option></select></div>
    <div><label className="label">Due date</label><input name="due_date" type="date" defaultValue={t?.due_date ?? ""} className="input" /></div>
    <div className="md:col-span-2"><label className="label">Description</label><textarea name="description" rows={3} defaultValue={t?.description ?? ""} className="input" /></div>
  </>);
}

function TaskForm({ campaigns, owners, onDone }: { campaigns: Opt[]; owners: string[]; onDone: () => void }) {
  const [state, run, pending] = useActionState<ActionResult | null, FormData>(async (p, fd) => { const r = await createTaskAction(p, fd); if (r.ok) onDone(); return r; }, null);
  return (<form action={run} className="grid gap-3 md:grid-cols-2"><Fields campaigns={campaigns} owners={owners} />
    <div className="md:col-span-2 flex items-center gap-3"><button className="btn" disabled={pending}>Create task</button>{state && !state.ok && <span className="text-sm text-red-600">{state.error}</span>}</div></form>);
}

function TaskDetail({ t, campaigns, owners, log, comments, onDone }: { t: Task; campaigns: Opt[]; owners: string[]; log: Log[]; comments: Comment[]; onDone: () => void }) {
  const [state, run, pending] = useActionState<ActionResult | null, FormData>(async (_, fd) => {
    const patch = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, typeof v === "string" && v.trim() === "" ? null : v]));
    return updateTaskAction(t.id, patch);
  }, null);
  const [comment, setComment] = useState(""); const [busy, start] = useTransition();
  return (
    <div className="space-y-4">
      <form action={run} className="grid gap-3 md:grid-cols-2"><Fields t={t} campaigns={campaigns} owners={owners} />
        <div className="md:col-span-2 flex items-center gap-3"><button className="btn" disabled={pending}>Save</button>
          <button type="button" className="btn-ghost" onClick={() => start(async () => { await updateTaskAction(t.id, { status: "archived" }); onDone(); })}>Archive</button>
          <button type="button" className="btn-ghost text-red-600" onClick={() => confirm("Delete this task permanently?") && start(async () => { await deleteTaskAction(t.id); onDone(); })}>Delete</button>
          {state && (state.ok ? <span className="text-sm text-emerald-600">Saved</span> : <span className="text-sm text-red-600">{state.error}</span>)}</div></form>
      <div><h3 className="mb-1 text-xs font-semibold uppercase text-slate-500">Comments</h3>
        <ul className="mb-2 space-y-1 text-sm">{comments.map((c, i) => <li key={i}>{c.body}<span className="text-xs text-slate-400"> — {c.author} · {dateLabel(c.created_at)}</span></li>)}{!comments.length && <li className="text-xs text-slate-400">No comments.</li>}</ul>
        <div className="flex gap-2"><input value={comment} onChange={(e) => setComment(e.target.value)} className="input" placeholder="Add a comment" /><button className="btn-ghost" disabled={busy || !comment.trim()} onClick={() => start(async () => { await addTaskCommentAction(t.id, comment); setComment(""); })}>Post</button></div></div>
      <div><h3 className="mb-1 text-xs font-semibold uppercase text-slate-500">Activity</h3>
        <ul className="space-y-0.5 text-xs text-slate-600">{log.map((l, i) => <li key={i}><b>{l.action}</b>{l.field ? ` ${l.field}: ${l.old_value ?? "—"} → ${l.new_value ?? "—"}` : ""}<span className="text-slate-400"> · {l.actor} · {dateLabel(l.created_at)}</span></li>)}{!log.length && <li className="text-slate-400">No activity.</li>}</ul></div>
    </div>
  );
}
