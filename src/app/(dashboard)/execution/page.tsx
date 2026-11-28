import { getDataset } from "@/lib/page-data";
import { createClient } from "@/lib/supabase/server";
import { PageHeader, SetupNotice } from "@/components/ui";
import { TasksBoard } from "@/components/tasks-board";

export default async function Execution() {
  const r = await getDataset();
  if (!r.ds) return <SetupNotice message={r.error} />;
  const sb = await createClient();
  const [{ data: log }, { data: comments }] = await Promise.all([
    sb.from("activity_log").select("entity_id,action,field,old_value,new_value,actor,created_at").eq("entity_type", "task").order("created_at", { ascending: false }).limit(300),
    sb.from("task_comments").select("task_id,body,author,created_at").order("created_at").limit(500),
  ]);
  const owners = [...new Set([...r.ds.teamMembers.filter((m) => m.active_status).map((m) => m.name), ...r.ds.tasks.map((t) => t.owner).filter(Boolean) as string[]])];
  return (
    <>
      <PageHeader title="Execution" subtitle="Tasks persist in Supabase and feed the overdue alerts on the Overview." />
      <TasksBoard tasks={r.ds.tasks} campaigns={r.ds.campaigns.filter((c) => c.status !== "archived").map((c) => ({ id: c.id, name: c.name }))} owners={owners} log={(log ?? []) as any} comments={(comments ?? []) as any} />
    </>
  );
}
