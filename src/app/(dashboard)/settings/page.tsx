import { getDataset } from "@/lib/page-data";
import { createClient } from "@/lib/supabase/server";
import { aiConfigStatus } from "@/lib/env";
import { Badge, Card, PageHeader, SetupNotice } from "@/components/ui";
import { SettingsForms } from "@/components/settings-forms";
import { dateLabel } from "@/lib/utils/format";

export default async function SettingsPage() {
  const r = await getDataset();
  if (!r.ds) return <SetupNotice message={r.error} />;
  const sb = await createClient();
  const [{ data: runs }, counts] = await Promise.all([
    sb.from("import_runs").select("*").order("started_at", { ascending: false }).limit(3),
    Promise.all(["source_people", "source_registrations", "source_registration_history", "source_checkins", "source_daily_marketing"].map(async (t) => [t, (await sb.from(t).select("*", { count: "exact", head: true })).count ?? 0] as const)),
  ]);
  const ai = aiConfigStatus();
  return (
    <>
      <PageHeader title="Settings" subtitle="Targets and thresholds here drive dashboard calculations and alerts." />
      <SettingsForms settings={r.ds.settings} targets={r.ds.targets} campaigns={r.ds.campaigns.map((c) => ({ id: c.id, name: c.name }))} team={r.ds.teamMembers} aiDefault={ai.defaultProvider} />
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="AI configuration (server)" note="Key values are never displayed.">
          <ul className="space-y-1 text-sm"><li>OpenRouter key (primary): {ai.openrouter ? <Badge tone="green">configured</Badge> : <Badge tone="amber">missing</Badge>} model <code>{ai.openrouterModel}</code> via <code>{ai.openrouterBaseUrl}</code></li><li>Gemini key (fallback): {ai.gemini ? <Badge tone="green">configured</Badge> : <Badge tone="amber">missing</Badge>} model <code>{ai.geminiModel}</code></li><li>Default provider (env): <code>{ai.defaultProvider}</code></li></ul>
        </Card>
        <Card title="Data import status">
          <ul className="space-y-1 text-sm">{counts.map(([t, n]) => <li key={t}>{t}: <b>{n}</b> rows</li>)}</ul>
          <p className="mt-2 text-xs text-slate-500">{runs?.length ? `Last import ${dateLabel(runs[0].started_at)}.` : "No import has been run. Historical metrics stay at zero until the workbook is imported."}</p>
        </Card>
      </div>
    </>
  );
}
