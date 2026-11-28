import { GoogleGenAI } from "@google/genai";
import { asSchema } from "ai";
import { aiConfigStatus, type ProviderId } from "@/lib/env";

export class AiConfigError extends Error {}
export class AiInputError extends Error {}
export class AiUnavailableError extends Error {}

export interface ConversationTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ToolDefinition {
  description?: string;
  inputSchema: Parameters<typeof asSchema>[0];
  execute?: (input: any, options: { toolCallId: string; messages: unknown[] }) => Promise<unknown> | unknown;
}

export interface ToolExecutionRecord {
  toolCallId: string;
  toolName: string;
  input: unknown;
  output: unknown;
  errorText?: string;
}

export interface ProviderStatusPayload {
  provider: ProviderId | "unavailable";
  modelId: string | null;
  fallback: boolean;
  label: string;
}

export interface AnalystTurnResult {
  text: string;
  toolCalls: ToolExecutionRecord[];
  provider: ProviderId;
  modelId: string;
  fallback: boolean;
  label: string;
}

export interface GeminiClientLike {
  interactions: {
    create(params: Record<string, unknown>, options?: { signal?: AbortSignal }): Promise<any>;
  };
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface AnalystRunOptions {
  messages: ConversationTurn[];
  systemPrompt: string;
  tools: Record<string, ToolDefinition>;
  preferredProvider?: ProviderId | null;
  signal?: AbortSignal;
  timeoutMs?: number;
  maxSteps?: number;
  geminiClient?: GeminiClientLike;
  fetchFn?: FetchLike;
}

const DEFAULT_TIMEOUT_MS = 25_000;
const DEFAULT_MAX_STEPS = 6;

export function formatProviderLabel(provider: ProviderId | "unavailable", modelId: string | null, fallback: boolean): string {
  if (provider === "unavailable") return "AI service unavailable";
  if (provider === "gemini") {
    if (fallback) {
      return modelId ? `Gemini — Fallback (${modelId})` : "Gemini — Fallback";
    }
    return "Gemini — Primary";
  }
  const modelLabel = modelId ? ` (${modelId})` : "";
  return fallback ? `OpenRouter — Fallback${modelLabel}` : `OpenRouter — Primary${modelLabel}`;
}

/** Provider-side failures (timeouts, rate limits, 5xx, outages, isolated auth/config) trigger fallback; user aborts & bad input do not. */
export function isFallbackEligibleError(err: unknown, userSignal?: AbortSignal): boolean {
  if (userSignal?.aborted) return false;
  if (err instanceof AiInputError) return false;
  if (err instanceof AiConfigError) return true;
  if (!(err instanceof Error)) return true;

  const status = (err as { status?: number; statusCode?: number }).status ?? (err as { statusCode?: number }).statusCode;
  if (status === 400 || status === 422) return false;
  if (status === 401 || status === 403 || status === 408 || status === 429 || (status !== undefined && status >= 500)) {
    return true;
  }

  const msg = `${err.name} ${err.message}`.toLowerCase();
  if (/abort|timeout|timed out|etimedout|econnreset|econnrefused|enotfound|fetch failed|rate.?limit|quota|resource.?exhausted|429|500|502|503|504|overloaded|unavailable|empty response/.test(msg)) {
    return true;
  }
  return true;
}

function cleanJsonSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === "$schema" || k === "additionalProperties") continue;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = cleanJsonSchema(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function toGeminiTools(tools: Record<string, ToolDefinition>) {
  return Object.entries(tools).map(([name, def]) => ({
    type: "function",
    name,
    description: def.description ?? name,
    parameters: cleanJsonSchema(asSchema(def.inputSchema).jsonSchema as Record<string, unknown>),
  }));
}

function toOpenAITools(tools: Record<string, ToolDefinition>) {
  return Object.entries(tools).map(([name, def]) => ({
    type: "function",
    function: {
      name,
      description: def.description ?? name,
      parameters: cleanJsonSchema(asSchema(def.inputSchema).jsonSchema as Record<string, unknown>),
    },
  }));
}

async function executeToolCall(
  tools: Record<string, ToolDefinition>,
  toolName: string,
  toolCallId: string,
  rawArgs: unknown,
): Promise<{ output: unknown; errorText?: string }> {
  const def = tools[toolName];
  if (!def || !def.execute) {
    return { output: { error: `Unknown tool: ${toolName}` }, errorText: `Unknown tool: ${toolName}` };
  }
  let parsedArgs: unknown = rawArgs;
  if (typeof rawArgs === "string") {
    try { parsedArgs = rawArgs.trim() ? JSON.parse(rawArgs) : {}; }
    catch { return { output: { error: `Invalid JSON arguments for ${toolName}` }, errorText: "Invalid tool arguments" }; }
  }
  try {
    const schema = asSchema(def.inputSchema);
    const validated = schema.validate ? await schema.validate(parsedArgs) : undefined;
    if (validated && !validated.success) {
      return { output: { error: `Invalid arguments for ${toolName}` }, errorText: "Validation failed" };
    }
    const input = validated && validated.success ? validated.value : parsedArgs;
    const output = await def.execute(input, { toolCallId, messages: [] });
    return { output };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Tool execution failed";
    return { output: { error: msg }, errorText: msg };
  }
}

async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, timeoutMs: number, parentSignal?: AbortSignal): Promise<T> {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort(parentSignal?.reason);
  if (parentSignal?.aborted) ctrl.abort(parentSignal.reason);
  else parentSignal?.addEventListener("abort", onAbort, { once: true });

  const timer = setTimeout(() => ctrl.abort(new Error(`Provider request timed out after ${timeoutMs}ms`)), timeoutMs);
  try {
    return await Promise.race([
      fn(ctrl.signal),
      new Promise<never>((_, reject) => {
        ctrl.signal.addEventListener("abort", () => {
          reject(ctrl.signal.reason instanceof Error ? ctrl.signal.reason : new Error("Request aborted or timed out"));
        }, { once: true });
      }),
    ]);
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener("abort", onAbort);
  }
}

export async function runGeminiTurn(opts: {
  apiKey: string;
  modelId: string;
  messages: ConversationTurn[];
  systemPrompt: string;
  tools: Record<string, ToolDefinition>;
  timeoutMs: number;
  maxSteps: number;
  signal?: AbortSignal;
  client?: GeminiClientLike;
}): Promise<{ text: string; toolCalls: ToolExecutionRecord[] }> {
  const client: GeminiClientLike = opts.client ?? new GoogleGenAI({ apiKey: opts.apiKey });
  const geminiTools = toGeminiTools(opts.tools);
  const toolRecords: ToolExecutionRecord[] = [];

  let nextInput: unknown = opts.messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    content: m.content,
  }));
  let previousInteractionId: string | undefined;

  for (let step = 0; step < opts.maxSteps; step++) {
    const params: Record<string, unknown> = {
      model: opts.modelId,
      input: nextInput,
      system_instruction: opts.systemPrompt,
      tools: geminiTools,
      generation_config: { temperature: 0.2, max_output_tokens: 8192 },
    };
    if (previousInteractionId) params.previous_interaction_id = previousInteractionId;

    const interaction = await withTimeout(
      (sig) => client.interactions.create(params, { signal: sig }),
      opts.timeoutMs,
      opts.signal,
    );

    if (interaction?.errors?.length) {
      throw new Error(`Gemini interaction error: ${interaction.errors[0]?.message ?? "provider fault"}`);
    }

    const outputs: any[] = Array.isArray(interaction?.outputs) ? interaction.outputs : [];
    const fnCalls = outputs.filter((o) => o?.type === "function_call");
    const texts = outputs.filter((o) => o?.type === "text" && typeof o.text === "string").map((o) => o.text);

    if (!fnCalls.length) {
      const text = texts.join("\n").trim();
      if (!text) throw new Error("Gemini returned an empty response");
      return { text, toolCalls: toolRecords };
    }

    const fnResults: unknown[] = [];
    for (let i = 0; i < fnCalls.length; i++) {
      const fc = fnCalls[i];
      const callId = String(fc.id ?? `gemini-call-${step}-${i}`);
      const name = String(fc.name ?? "");
      const exec = await executeToolCall(opts.tools, name, callId, fc.arguments ?? {});
      toolRecords.push({ toolCallId: callId, toolName: name, input: fc.arguments ?? {}, output: exec.output, errorText: exec.errorText });
      fnResults.push({
        type: "function_result",
        call_id: callId,
        name,
        result: exec.output,
      });
    }

    if (interaction?.id) {
      previousInteractionId = interaction.id;
      nextInput = fnResults;
    } else {
      nextInput = [...(Array.isArray(nextInput) ? nextInput : []), ...fnResults];
    }
  }

  throw new Error("Gemini exceeded maximum tool-calling steps without producing a final response");
}

export async function runOpenRouterTurn(opts: {
  apiKey: string;
  baseUrl: string;
  modelId: string;
  siteUrl?: string;
  siteName?: string;
  messages: ConversationTurn[];
  systemPrompt: string;
  tools: Record<string, ToolDefinition>;
  timeoutMs: number;
  maxSteps: number;
  signal?: AbortSignal;
  fetchFn?: FetchLike;
}): Promise<{ text: string; toolCalls: ToolExecutionRecord[] }> {
  const doFetch: FetchLike = opts.fetchFn ?? fetch;
  const endpoint = `${opts.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const openAiTools = toOpenAITools(opts.tools);
  const toolRecords: ToolExecutionRecord[] = [];

  const chatMessages: Record<string, unknown>[] = [
    { role: "system", content: opts.systemPrompt },
    ...opts.messages.map((m) => ({ role: m.role, content: m.content })),
  ];

  const headers: Record<string, string> = {
    Authorization: `Bearer ${opts.apiKey}`,
    "Content-Type": "application/json",
  };
  if (opts.siteUrl) headers["HTTP-Referer"] = opts.siteUrl;
  if (opts.siteName) headers["X-OpenRouter-Title"] = opts.siteName;

  for (let step = 0; step < opts.maxSteps; step++) {
    const payload: Record<string, unknown> = {
      model: opts.modelId,
      messages: chatMessages,
      temperature: 0.2,
    };
    if (openAiTools.length > 0) {
      payload.tools = openAiTools;
      payload.tool_choice = "auto";
    }

    const res = await withTimeout(
      (sig) =>
        doFetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
          signal: sig,
        }),
      opts.timeoutMs,
      opts.signal,
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      const err = new Error(`OpenRouter API HTTP ${res.status}: ${errBody.slice(0, 200) || res.statusText}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }

    const data: any = await res.json();
    const message = data?.choices?.[0]?.message;
    if (!message) throw new Error("OpenRouter returned an empty response");

    const toolCalls: any[] = Array.isArray(message.tool_calls) ? message.tool_calls : [];
    if (!toolCalls.length) {
      const content = typeof message.content === "string" ? message.content.trim() : "";
      if (!content) throw new Error("OpenRouter returned an empty response");
      return { text: content, toolCalls: toolRecords };
    }

    chatMessages.push({
      role: "assistant",
      content: message.content ?? null,
      tool_calls: toolCalls,
    });

    for (let i = 0; i < toolCalls.length; i++) {
      const tc = toolCalls[i];
      const callId = String(tc.id ?? `openrouter-call-${step}-${i}`);
      const name = String(tc.function?.name ?? "");
      const rawArgs = tc.function?.arguments ?? "{}";
      let parsedInput: unknown = rawArgs;
      if (typeof rawArgs === "string") {
        try { parsedInput = JSON.parse(rawArgs); } catch { parsedInput = rawArgs; }
      }
      const exec = await executeToolCall(opts.tools, name, callId, rawArgs);
      toolRecords.push({ toolCallId: callId, toolName: name, input: parsedInput, output: exec.output, errorText: exec.errorText });
      chatMessages.push({
        role: "tool",
        tool_call_id: callId,
        content: JSON.stringify(exec.output),
      });
    }
  }

  throw new Error("OpenRouter exceeded maximum tool-calling steps without producing a final response");
}

export async function runAnalystWithFallback(opts: AnalystRunOptions): Promise<AnalystTurnResult> {
  if (!opts.messages.length) throw new AiInputError("Messages cannot be empty.");

  const cfg = aiConfigStatus();
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || "";
  const openrouterKey = process.env.OPENROUTER_API_KEY || "";
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxSteps = opts.maxSteps ?? DEFAULT_MAX_STEPS;

  const primary: ProviderId = opts.preferredProvider ?? cfg.defaultProvider;
  const order: ProviderId[] = primary === "openrouter" ? ["openrouter", "gemini"] : ["gemini", "openrouter"];

  let primaryError: unknown = null;

  for (let i = 0; i < order.length; i++) {
    const provider = order[i];
    const isFallback = i > 0;

    if (provider === "gemini") {
      if (!geminiKey && !opts.geminiClient) {
        const err = new AiConfigError("Gemini API key is not configured on the server.");
        if (!isFallback) {
          primaryError = err;
          console.error("[ai] Gemini unavailable (no GEMINI_API_KEY); attempting OpenRouter fallback.");
          continue;
        }
        throw new AiUnavailableError("AI service temporarily unavailable.");
      }

      try {
        const res = await runGeminiTurn({
          apiKey: geminiKey,
          modelId: cfg.geminiModel,
          messages: opts.messages,
          systemPrompt: opts.systemPrompt,
          tools: opts.tools,
          timeoutMs,
          maxSteps,
          signal: opts.signal,
          client: opts.geminiClient,
        });
        return {
          ...res,
          provider: "gemini",
          modelId: cfg.geminiModel,
          fallback: isFallback,
          label: formatProviderLabel("gemini", cfg.geminiModel, isFallback),
        };
      } catch (err) {
        if (!isFallback && isFallbackEligibleError(err, opts.signal)) {
          primaryError = err;
          console.warn(`[ai] Gemini failed (${err instanceof Error ? err.message : "unknown error"}); falling back to OpenRouter (${cfg.openrouterModel}).`);
          continue;
        }
        if (err instanceof AiInputError) throw err;
        throw new AiUnavailableError("AI service temporarily unavailable. Please try again.");
      }
    }

    if (provider === "openrouter") {
      if (!openrouterKey && !opts.fetchFn) {
        const err = new AiConfigError("OpenRouter API key is not configured on the server.");
        if (!isFallback) {
          primaryError = err;
          console.error("[ai] OpenRouter unavailable (no OPENROUTER_API_KEY); attempting Gemini fallback.");
          continue;
        }
        throw new AiUnavailableError(primaryError instanceof Error ? "AI service temporarily unavailable. Please try again." : err.message);
      }

      try {
        const res = await runOpenRouterTurn({
          apiKey: openrouterKey,
          baseUrl: cfg.openrouterBaseUrl,
          modelId: cfg.openrouterModel,
          siteUrl: cfg.openrouterSiteUrl,
          siteName: cfg.openrouterSiteName,
          messages: opts.messages,
          systemPrompt: opts.systemPrompt,
          tools: opts.tools,
          timeoutMs,
          maxSteps,
          signal: opts.signal,
          fetchFn: opts.fetchFn,
        });
        return {
          ...res,
          provider: "openrouter",
          modelId: cfg.openrouterModel,
          fallback: isFallback,
          label: formatProviderLabel("openrouter", cfg.openrouterModel, isFallback),
        };
      } catch (err) {
        if (!isFallback && isFallbackEligibleError(err, opts.signal)) {
          primaryError = err;
          console.warn(`[ai] OpenRouter failed (${err instanceof Error ? err.message : "unknown error"}); falling back to Gemini (${cfg.geminiModel}).`);
          continue;
        }
        if (err instanceof AiInputError) throw err;
        throw new AiUnavailableError("AI service temporarily unavailable. Please try again.");
      }
    }
  }

  throw new AiUnavailableError("AI service temporarily unavailable. Please try again.");
}
