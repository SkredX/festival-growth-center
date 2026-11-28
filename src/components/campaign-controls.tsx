"use client";
import { useState, useTransition } from "react";
import { updateCampaignAction } from "@/app/actions";

export function StatusControls({ id, status }: { id: string; status: string }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null);
  const set = (s: string) => start(async () => { const r = await updateCampaignAction(id, { status: s }); setErr(r.ok ? null : r.error); });
  return (
    <div className="flex items-center gap-2">
      {status === "active" ? <button className="btn-ghost" disabled={pending} onClick={() => set("paused")}>Pause</button> : status !== "archived" && <button className="btn-ghost" disabled={pending} onClick={() => set("active")}>{status === "paused" ? "Resume" : "Activate"}</button>}
      {status !== "archived" ? <button className="btn-ghost" disabled={pending} onClick={() => confirm("Archive this campaign?") && set("archived")}>Archive</button> : <button className="btn-ghost" disabled={pending} onClick={() => set("draft")}>Restore</button>}
      {err && <span className="text-xs text-red-600">{err}</span>}
    </div>
  );
}
