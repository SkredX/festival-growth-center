import { convertToModelMessages, stepCountIs, streamText, type UIMessage } from "ai";
import { createClient } from "@/lib/supabase/server";
import { getModel, AiConfigError } from "@/lib/ai/provider";
import { buildTools } from "@/lib/ai/tools";
import { SYSTEM_PROMPT } from "@/lib/ai/prompt";
import { rateLimit } from "@/lib/ai/ratelimit";
import { DEFAULT_SETTINGS } from "@/lib/data";

export const maxDuration = 60;
const UUID = /^[0-9a-f-]{36}$/i;
const text = (m: UIMessage) => m.parts.filter((p) => p.type === "text").map((p: any) => p.text).join("\n");

export async function POST(req: Request) {
  let sb: Awaited<ReturnType<typeof createClient>>;
  try { sb = await createClient(); } catch (e) { return Response.json({ error: e instanceof Error ? e.message : "Server is not configured" }, { status: 503 }); }
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!rateLimit(user.id)) return Response.json({ error: "Too many requests. Please wait a minute." }, { status: 429 });

  let body: { messages?: UIMessage[]; sessionId?: string };
  try { body = await req.json(); } catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }
  const messages = body.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 60) return Response.json({ error: "Invalid messages" }, { status: 400 });

  const { data: s } = await sb.from("app_settings").select("value").eq("key", "general").maybeSingle();
  const preferred = ((s?.value as any)?.ai_provider ?? DEFAULT_SETTINGS.ai_provider) as "gemini" | "grok" | null;
  let picked;
  try { picked = getModel(preferred); }
  catch (e) { return Response.json({ error: e instanceof AiConfigError ? e.message : "AI provider error" }, { status: 503 }); }

  const result = streamText({
    model: picked.model, system: SYSTEM_PROMPT, messages: await convertToModelMessages(messages),
    tools: buildTools(sb), stopWhen: stepCountIs(6), temperature: 0.2,
  });

  const sessionId = body.sessionId && UUID.test(body.sessionId) ? body.sessionId : null;
  return result.toUIMessageStreamResponse({
    originalMessages: messages,
    onError: () => "The AI provider returned an error. Check the provider key/model configuration and try again.",
    onFinish: async ({ responseMessage }) => {
      if (!sessionId) return;
      try { // best effort; only message text is stored (no tool payloads, no secrets)
        const lastUser = [...messages].reverse().find((m) => m.role === "user");
        await sb.from("chat_sessions").upsert({ id: sessionId, title: lastUser ? text(lastUser).slice(0, 80) : null }, { onConflict: "id", ignoreDuplicates: true });
        const rows = [lastUser && { session_id: sessionId, role: "user", content: text(lastUser).slice(0, 4000) },
          { session_id: sessionId, role: "assistant", content: text(responseMessage).slice(0, 8000) }].filter(Boolean);
        await sb.from("chat_messages").insert(rows as any[]);
      } catch { console.error("chat persistence failed"); }
    },
  });
}
