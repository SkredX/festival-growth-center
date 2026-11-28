import { CampaignForm } from "@/components/campaign-form";
import { Card, PageHeader } from "@/components/ui";
import { createCampaignAction } from "@/app/actions";
import { getDataset } from "@/lib/page-data";

export default async function NewCampaign() {
  const r = await getDataset();
  return (
    <>
      <PageHeader title="New campaign" subtitle="New campaigns carry no historical actuals. Mark them as planning assumptions or scenarios." />
      <Card><CampaignForm action={createCampaignAction} isNew owners={r.ds?.teamMembers.map((t) => t.name) ?? []} /></Card>
    </>
  );
}
