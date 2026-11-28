import { createUIMessageStream, createUIMessageStreamResponse, type UIMessage } from "ai";
import { createClient } from "@/lib/supabase/server";
import {
  AiConfigError,
  AiInputError,
  AiUnavailableError,
  runAnalystWithFallback,
  type ConversationTurn,
} from "@/lib/ai/provider";
import { buildTools } from "@/lib/ai/tools";
import { SYSTEM_PROMPT } from "@/lib/ai/prompt";
import { rateLimit } from "@/lib/ai/ratelimit";
import { DEFAULT_SETTINGS } from "@/lib/data";
import type { ProviderId } from "@/lib/env";

export const maxDuration = 60;
const UUID = /^[0-9a-f-]{36}$/i;

const extractText = (m: UIMessage) =>
  (m.parts ?? [])
    .filter((p): p is { type: "text"; text: string } => p.type === "text" && typeof (p as any).text === "string")
    .map((p) => p.text)
    .join("\n")
    .trim();

function toConversationTurns(messages: UIMessage[]): ConversationTurn[] {
  return messages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: extractText(m),
    }))
    .filter((m) => m.content.length > 0);
}

export async function POST(req: Request) {
  let sb: Awaited<ReturnType<typeof createClient>>;
  try {
    sb = await createClient();
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Server is not configured" }, { status: 503 });
  }

  const { data: { user } } = await sb.auth.getUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!rateLimit(user.id)) return Response.json({ error: "Too many requests. Please wait a minute." }, { status: 429 });

  let body: { messages?: UIMessage[]; sessionId?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const messages = body.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 60) {
    return Response.json({ error: "Invalid messages" }, { status: 400 });
  }

  const turns = toConversationTurns(messages);
  if (!turns.length || turns[turns.length - 1].role !== "user") {
    return Response.json({ error: "Invalid conversation turns" }, { status: 400 });
  }

  const { data: s } = await sb.from("app_settings").select("value").eq("key", "general").maybeSingle();
  const preferred = ((s?.value as any)?.ai_provider ?? DEFAULT_SETTINGS.ai_provider) as ProviderId | null;

  let result;
  try {
    result = await runAnalystWithFallback({
      messages: turns,
      systemPrompt: SYSTEM_PROMPT,
      tools: buildTools(sb) as any,
      preferredProvider: preferred,
      signal: req.signal,
    });
  } catch (e) {
    if (e instanceof AiInputError) {
      return Response.json({ error: e.message }, { status: 400 });
    }
    console.error("[api/chat] AI analyst unavailable:", e instanceof Error ? `${e.name}: ${e.message}` : "unknown error");
    if (e instanceof AiUnavailableError || e instanceof AiConfigError) {
      return Response.json(
        {
          error: "AI service is temporarily unavailable. Your conversation is preserved so you can retry.",
          providerStatus: { provider: "unavailable", modelId: null, fallback: false, label: "AI service unavailable" },
        },
        { status: 503 },
      );
    }
    return Response.json(
      {
        error: "AI service is temporarily unavailable. Your conversation is preserved so you can retry.",
        providerStatus: { provider: "unavailable", modelId: null, fallback: false, label: "AI service unavailable" },
      },
      { status: 503 },
    );
  }

  const sessionId = body.sessionId && UUID.test(body.sessionId) ? body.sessionId : null;
  const textId = crypto.randomUUID();

  const stream = createUIMessageStream({
    originalMessages: messages,
    execute: async ({ writer }) => {
      writer.write({ type: "start" });
      writer.write({ type: "start-step" });

      for (const tc of result.toolCalls) {
        writer.write({
          type: "tool-input-available",
          toolCallId: tc.toolCallId,
          toolName: tc.toolName,
          input: tc.input,
        });
        if (tc.errorText) {
          writer.write({
            type: "tool-output-error",
            toolCallId: tc.toolCallId,
            errorText: tc.errorText,
          });
        } else {
          writer.write({
            type: "tool-output-available",
            toolCallId: tc.toolCallId,
            output: tc.output,
          });
        }
      }

      writer.write({
        type: "data-provider",
        data: {
          provider: result.provider,
          modelId: result.modelId,
          fallback: result.fallback,
          label: result.label,
        },
      } as any);

      writer.write({ type: "text-start", id: textId });
      writer.write({ type: "text-delta", id: textId, delta: result.text });
      writer.write({ type: "text-end", id: textId });
      writer.write({ type: "finish-step" });
      writer.write({ type: "finish", finishReason: "stop" });
    },
    onFinish: async ({ responseMessage }) => {
      if (!sessionId) return;
      try {
        // best effort; only message text is stored (no tool payloads, no secrets)
        const lastUser = [...messages].reverse().find((m) => m.role === "user");
        const assistantText = extractText(responseMessage) || result.text;
        await sb
          .from("chat_sessions")
          .upsert({ id: sessionId, title: lastUser ? extractText(lastUser).slice(0, 80) : null }, { onConflict: "id", ignoreDuplicates: true });
        const rows = [
          lastUser && { session_id: sessionId, role: "user", content: extractText(lastUser).slice(0, 4000) },
          { session_id: sessionId, role: "assistant", content: assistantText.slice(0, 8000) },
        ].filter(Boolean);
        await sb.from("chat_messages").insert(rows as any[]);
      } catch {
        console.error("chat persistence failed");
      }
    },
  });

  return createUIMessageStreamResponse({ stream });
}
