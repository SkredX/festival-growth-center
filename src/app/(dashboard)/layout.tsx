import { redirect } from "next/navigation";
import { Sidebar, Topbar } from "@/components/shell";
import { createClient } from "@/lib/supabase/server";
import { getDataset } from "@/lib/page-data";
import { computeOverview, defaultAsOf } from "@/lib/analytics/engine";
import { supabaseConfig } from "@/lib/env";
import { SetupNotice } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const cfg = supabaseConfig();
  if ("error" in cfg) return <main className="p-8"><SetupNotice message={cfg.error} /></main>;
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect("/login");
  const r = await getDataset();
  const alertCount = r.ds ? computeOverview(r.ds, {}).alerts.length : 0;
  const win = r.ds ? `As of ${defaultAsOf(r.ds).slice(0, 10)}` : "—";
  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar email={user.email ?? ""} alertCount={alertCount} hasHistory={Boolean(r.ds?.hasHistoricalData)} window={win} />
        <main className="flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
