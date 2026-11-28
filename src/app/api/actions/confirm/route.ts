import { createClient } from "@/lib/supabase/server";
import { confirmPayload } from "@/lib/validations";
import { revalidatePath } from "next/cache";

/** The ONLY path by which AI-proposed writes are executed - invoked by an explicit user click. Re-validated server-side. */
export async function POST(req: Request) {
  let sb: Awaited<ReturnType<typeof createClient>>;
  try { sb = await createClient(); } catch (e) { return Response.json({ error: e instanceof Error ? e.message : "Server is not configured" }, { status: 503 }); }
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = confirmPayload.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid payload", issues: parsed.error.issues.map((i) => i.message) }, { status: 400 });
  const actor = `${user.email ?? user.id} (via AI analyst, confirmed)`;
  const p = parsed.data;
  if (p.kind === "create_task") {
    const { data, error } = await sb.rpc("create_task", { p: p.task, p_actor: actor });
    if (error) return Response.json({ error: error.message }, { status: 400 });
    revalidatePath("/", "layout"); return Response.json({ ok: true, id: (data as any).id });
  }
  const { error } = await sb.rpc("apply_campaign_update", { p_id: p.campaign_id, p_patch: p.patch, p_actor: actor });
  if (error) return Response.json({ error: error.message }, { status: 400 });
  revalidatePath("/", "layout"); return Response.json({ ok: true });
}
