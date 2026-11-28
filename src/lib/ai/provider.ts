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
  const suffix = modelId ? ` (${modelId})` : "";
  if (provider === "openrouter") {
    return fallback ? `OpenRouter — Fallback${suffix}` : `OpenRouter — Primary${suffix}`;
  }
  return fallback ? `Gemini — Fallback${suffix}` : `Gemini — Primary${suffix}`;
}

export type ProviderErrorCategory = "auth" | "payment_required" | "rate_limit" | "timeout" | "outage" | "malformed_request" | "config" | "unknown";

function redactSecrets(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/\b(sk-or-v1-[A-Za-z0-9_-]+|AIza[A-Za-z0-9_-]+)\b/g, "[REDACTED]");
}

export function classifyProviderError(err: unknown): { category: ProviderErrorCategory; status?: number; safeMessage: string } {
  if (err instanceof AiInputError) {
    return { category: "malformed_request", status: 400, safeMessage: redactSecrets(err.message) };
  }
  if (err instanceof AiConfigError) {
    return { category: "config", safeMessage: redactSecrets(err.message) };
  }
  if (!(err instanceof Error)) {
    return { category: "unknown", safeMessage: "Non-Error failure thrown by provider" };
  }

  const status = (err as { status?: number; statusCode?: number }).status ?? (err as { statusCode?: number }).statusCode;
  const msg = redactSecrets(`${err.name}: ${err.message}`).slice(0, 240);
  const lower = msg.toLowerCase();

  if (status === 400 || status === 422) return { category: "malformed_request", status, safeMessage: msg };
  if (status === 402 || /more credits|fewer max_tokens|payment required/.test(lower)) {
    return { category: "payment_required", status: status ?? 402, safeMessage: msg };
  }
  if (status === 401 || status === 403 || /unauthorized|invalid.?api.?key|permission.?denied|forbidden/.test(lower)) {
    return { category: "auth", status, safeMessage: msg };
  }
  if (status === 429 || /rate.?limit|quota|resource.?exhausted|too many requests|429/.test(lower)) {
    return { category: "rate_limit", status, safeMessage: msg };
  }
  if (status === 408 || /abort|timeout|timed out|etimedout/.test(lower)) {
    return { category: "timeout", status, safeMessage: msg };
  }
  if ((status !== undefined && status >= 500) || /econnreset|econnrefused|enotfound|fetch failed|500|502|503|504|overloaded|unavailable|empty response/.test(lower)) {
    return { category: "outage", status, safeMessage: msg };
  }
  return { category: "unknown", status, safeMessage: msg };
}

/** Provider-side failures (timeouts, rate limits, 5xx, outages, auth/config) trigger fallback; user aborts & bad input do not. */
export function isFallbackEligibleError(err: unknown, userSignal?: AbortSignal): boolean {
  if (userSignal?.aborted) return false;
  const { category } = classifyProviderError(err);
  if (category === "malformed_request") return false;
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

export function toGeminiInputSteps(messages: ConversationTurn[]) {
  return messages.map((m) => ({
    type: m.role === "assistant" ? ("model_output" as const) : ("user_input" as const),
    content: [{ type: "text" as const, text: m.content }],
  }));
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

  let nextInput: unknown = toGeminiInputSteps(opts.messages);
  let previousInteractionId: string | undefined;

  for (let step = 0; step < opts.maxSteps; step++) {
    const params: Record<string, unknown> = {
      model: opts.modelId,
      input: nextInput,
      system_instruction: opts.systemPrompt,
      tools: geminiTools,
      generation_config: { temperature: 0.2, max_output_tokens: 4096 },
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

    const fnCallSteps: unknown[] = [];
    const fnResults: unknown[] = [];
    for (let i = 0; i < fnCalls.length; i++) {
      const fc = fnCalls[i];
      const callId = String(fc.id ?? `gemini-call-${step}-${i}`);
      const name = String(fc.name ?? "");
      const args = fc.arguments ?? {};
      const exec = await executeToolCall(opts.tools, name, callId, args);
      toolRecords.push({ toolCallId: callId, toolName: name, input: args, output: exec.output, errorText: exec.errorText });
      fnCallSteps.push({
        type: "function_call",
        id: callId,
        name,
        arguments: typeof args === "object" && args !== null ? args : {},
      });
      fnResults.push({
        type: "function_result",
        call_id: callId,
        name,
        result: typeof exec.output === "string" ? exec.output : JSON.stringify(exec.output),
        ...(exec.errorText ? { is_error: true } : {}),
      });
    }

    if (interaction?.id) {
      previousInteractionId = interaction.id;
      nextInput = fnResults;
    } else {
      nextInput = [...(Array.isArray(nextInput) ? nextInput : []), ...fnCallSteps, ...fnResults];
    }
  }

  throw new Error("Gemini exceeded maximum tool-calling steps without producing a final response");
}

export async function runOpenRouterTurn(opts: {
  apiKey: string;
  baseUrl: string;
  modelId: string;
  maxTokens?: number;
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
  const maxTokens = opts.maxTokens && opts.maxTokens > 0 ? opts.maxTokens : 4096;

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
      max_tokens: maxTokens,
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
  const order: ProviderId[] = primary === "gemini" ? ["gemini", "openrouter"] : ["openrouter", "gemini"];

  let primaryError: unknown = null;

  for (let i = 0; i < order.length; i++) {
    const provider = order[i];
    const isFallback = i > 0;

    if (provider === "gemini") {
      if (!geminiKey && !opts.geminiClient) {
        const err = new AiConfigError("Gemini API key is not configured on the server.");
        if (!isFallback) {
          primaryError = err;
          console.error("[ai] Gemini primary unavailable (config: missing GEMINI_API_KEY); attempting OpenRouter fallback.");
          continue;
        }
        const pDiag = classifyProviderError(primaryError);
        console.error(`[ai] Both providers failed: primary=openrouter (${pDiag.category}${pDiag.status ? ` HTTP ${pDiag.status}` : ""}: ${pDiag.safeMessage}); fallback=gemini (config: missing GEMINI_API_KEY).`);
        throw new AiUnavailableError("AI service temporarily unavailable. Please try again.");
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
        const diag = classifyProviderError(err);
        if (!isFallback && isFallbackEligibleError(err, opts.signal)) {
          primaryError = err;
          console.warn(`[ai] Gemini primary failed (${diag.category}${diag.status ? ` HTTP ${diag.status}` : ""}: ${diag.safeMessage}); falling back to OpenRouter (${cfg.openrouterModel}).`);
          continue;
        }
        if (err instanceof AiInputError) throw err;
        const pDiag = primaryError ? classifyProviderError(primaryError) : null;
        console.error(`[ai] Gemini ${isFallback ? "fallback" : "primary"} failed (${diag.category}${diag.status ? ` HTTP ${diag.status}` : ""}: ${diag.safeMessage})${pDiag ? `; prior primary failure (${pDiag.category}: ${pDiag.safeMessage})` : ""}.`);
        throw new AiUnavailableError("AI service temporarily unavailable. Please try again.");
      }
    }

    if (provider === "openrouter") {
      if (!openrouterKey && !opts.fetchFn) {
        const err = new AiConfigError("OpenRouter API key is not configured on the server.");
        if (!isFallback) {
          primaryError = err;
          console.error("[ai] OpenRouter primary unavailable (config: missing OPENROUTER_API_KEY); attempting Gemini fallback.");
          continue;
        }
        const pDiag = classifyProviderError(primaryError);
        console.error(`[ai] Both providers failed: primary=gemini (${pDiag.category}${pDiag.status ? ` HTTP ${pDiag.status}` : ""}: ${pDiag.safeMessage}); fallback=openrouter (config: missing OPENROUTER_API_KEY).`);
        throw new AiUnavailableError("AI service temporarily unavailable. Please try again.");
      }

      try {
        const res = await runOpenRouterTurn({
          apiKey: openrouterKey,
          baseUrl: cfg.openrouterBaseUrl,
          modelId: cfg.openrouterModel,
          maxTokens: cfg.openrouterMaxTokens,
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
        const diag = classifyProviderError(err);
        if (!isFallback && isFallbackEligibleError(err, opts.signal)) {
          primaryError = err;
          console.warn(`[ai] OpenRouter primary failed (${diag.category}${diag.status ? ` HTTP ${diag.status}` : ""}: ${diag.safeMessage}); falling back to Gemini (${cfg.geminiModel}).`);
          continue;
        }
        if (err instanceof AiInputError) throw err;
        const pDiag = primaryError ? classifyProviderError(primaryError) : null;
        console.error(`[ai] OpenRouter ${isFallback ? "fallback" : "primary"} failed (${diag.category}${diag.status ? ` HTTP ${diag.status}` : ""}: ${diag.safeMessage})${pDiag ? `; prior primary failure (${pDiag.category}: ${pDiag.safeMessage})` : ""}.`);
        throw new AiUnavailableError("AI service temporarily unavailable. Please try again.");
      }
    }
  }

  throw new AiUnavailableError("AI service temporarily unavailable. Please try again.");
}
