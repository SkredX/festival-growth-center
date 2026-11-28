import fs from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { UIMessage } from "ai";
import {
  AiInputError,
  AiUnavailableError,
  classifyProviderError,
  formatProviderLabel,
  runAnalystWithFallback,
  toGeminiInputSteps,
  type GeminiClientLike,
  type ToolDefinition,
} from "@/lib/ai/provider";
import { SYSTEM_PROMPT } from "@/lib/ai/prompt";
import { rateLimit } from "@/lib/ai/ratelimit";
import { aiConfigStatus } from "@/lib/env";
import { getLatestProviderIndicator } from "@/components/chat";
import { computeOverview } from "@/lib/analytics/engine";
import { fixture } from "./fixtures";

function makeTestTools(): Record<string, ToolDefinition> {
  const ds = fixture();
  let taskMutationCalled = false;
  return {
    get_overview_metrics: {
      description: "Get overview KPIs",
      inputSchema: z.object({}),
      execute: () => {
        const o = computeOverview(ds, { to: "2025-02-15" });
        return { kpis: o.kpis };
      },
    },
    create_task: {
      description: "Prepare a task proposal (requires explicit confirmation)",
      inputSchema: z.object({ title: z.string(), owner: z.string().optional() }),
      execute: ({ title, owner }) => {
        expect(taskMutationCalled).toBe(false);
        return {
          requiresConfirmation: true,
          status: "awaiting_confirmation",
          kind: "create_task",
          proposal: { kind: "create_task", task: { title, owner: owner ?? null, status: "todo" } },
        };
      },
    },
  };
}

describe("AI provider failover (OpenRouter primary -> Gemini fallback)", () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.AI_PROVIDER;
    process.env.OPENROUTER_API_KEY = "sk-or-v1-test-openrouter-secret-key";
    process.env.GEMINI_API_KEY = "AIzaTestGeminiSecretKey";
    process.env.OPENROUTER_MODEL = "anthropic/claude-sonnet-4.6";
    process.env.GEMINI_MODEL = "gemini-4-hydrogen";
    process.env.OPENROUTER_SITE_URL = "https://festival-os.example.com";
    process.env.OPENROUTER_SITE_NAME = "Festival OS";
  });

  afterEach(() => {
    process.env = { ...origEnv };
    vi.restoreAllMocks();
  });

  it("1. returns OpenRouter response when OpenRouter succeeds as primary", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: "Verified attendees: 1." } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const geminiCreate = vi.fn();

    const res = await runAnalystWithFallback({
      messages: [{ role: "user", content: "How many verified attendees?" }],
      systemPrompt: SYSTEM_PROMPT,
      tools: makeTestTools(),
      fetchFn,
      geminiClient: { interactions: { create: geminiCreate } },
    });

    expect(res.provider).toBe("openrouter");
    expect(res.modelId).toBe("anthropic/claude-sonnet-4.6");
    expect(res.fallback).toBe(false);
    expect(res.label).toBe("OpenRouter — Primary (anthropic/claude-sonnet-4.6)");
    expect(res.text).toBe("Verified attendees: 1.");
    expect(geminiCreate).not.toHaveBeenCalled();
    expect(fetchFn).toHaveBeenCalledWith(
      "https://openrouter.ai/api/v1/chat/completions",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer sk-or-v1-test-openrouter-secret-key",
          "Content-Type": "application/json",
          "HTTP-Referer": "https://festival-os.example.com",
          "X-OpenRouter-Title": "Festival OS",
        }),
      }),
    );
    const sentBody = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body));
    expect(sentBody.max_tokens).toBe(4096);
  });

  it("2. falls back to Gemini on OpenRouter HTTP 402, timeout, rate limit, or server error without retrying 402", async () => {
    const geminiClient: GeminiClientLike = {
      interactions: {
        create: vi.fn().mockResolvedValue({
          id: "int-fallback-1",
          outputs: [{ type: "text", text: "Gemini fallback response." }],
        }),
      },
    };

    // HTTP 402 payment_required -> immediate fallback, no retry
    const paymentFetch = vi.fn().mockResolvedValue(
      new Response("This request requires more credits, or fewer max_tokens.", { status: 402 }),
    );
    const payRes = await runAnalystWithFallback({
      messages: [
        { role: "user", content: "Earlier question" },
        { role: "assistant", content: "Earlier answer" },
        { role: "user", content: "Follow-up" },
      ],
      systemPrompt: SYSTEM_PROMPT,
      tools: makeTestTools(),
      fetchFn: paymentFetch,
      geminiClient,
    });
    expect(paymentFetch).toHaveBeenCalledTimes(1);
    expect(payRes.provider).toBe("gemini");
    expect(payRes.fallback).toBe(true);
    expect(geminiClient.interactions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        input: [
          { type: "user_input", content: [{ type: "text", text: "Earlier question" }] },
          { type: "model_output", content: [{ type: "text", text: "Earlier answer" }] },
          { type: "user_input", content: [{ type: "text", text: "Follow-up" }] },
        ],
      }),
      expect.anything(),
    );

    // Timeout
    const timeoutFetch = vi.fn().mockImplementation(
      () => new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 200)),
    );
    const timeoutRes = await runAnalystWithFallback({
      messages: [{ role: "user", content: "Status?" }],
      systemPrompt: SYSTEM_PROMPT,
      tools: makeTestTools(),
      timeoutMs: 25,
      fetchFn: timeoutFetch,
      geminiClient,
    });
    expect(timeoutRes.provider).toBe("gemini");
    expect(timeoutRes.modelId).toBe("gemini-4-hydrogen");
    expect(timeoutRes.fallback).toBe(true);
    expect(timeoutRes.label).toBe("Gemini — Fallback (gemini-4-hydrogen)");

    // 429 rate limit
    const rateLimitFetch = vi.fn().mockResolvedValue(new Response("Rate limit exceeded", { status: 429 }));
    const rlRes = await runAnalystWithFallback({
      messages: [{ role: "user", content: "Compare campaigns" }],
      systemPrompt: SYSTEM_PROMPT,
      tools: makeTestTools(),
      fetchFn: rateLimitFetch,
      geminiClient,
    });
    expect(rlRes.provider).toBe("gemini");
    expect(rlRes.fallback).toBe(true);

    // 503 outage
    const outageFetch = vi.fn().mockResolvedValue(new Response("Service unavailable", { status: 503 }));
    const outageRes = await runAnalystWithFallback({
      messages: [{ role: "user", content: "Budget remaining?" }],
      systemPrompt: SYSTEM_PROMPT,
      tools: makeTestTools(),
      fetchFn: outageFetch,
      geminiClient,
    });
    expect(outageRes.provider).toBe("gemini");
    expect(outageRes.fallback).toBe(true);
  });

  it("3. throws AiUnavailableError when both fail and does not fall back on malformed 400/empty input", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response("Upstream error", { status: 502 }));
    const geminiClient: GeminiClientLike = {
      interactions: { create: vi.fn().mockRejectedValue(Object.assign(new Error("503 Unavailable"), { status: 503 })) },
    };

    await expect(
      runAnalystWithFallback({
        messages: [{ role: "user", content: "Hello" }],
        systemPrompt: SYSTEM_PROMPT,
        tools: makeTestTools(),
        fetchFn,
        geminiClient,
      }),
    ).rejects.toThrow(AiUnavailableError);

    // Malformed 400 from primary should NOT silently switch to Gemini
    const badReqFetch = vi.fn().mockResolvedValue(new Response("Bad request", { status: 400 }));
    const fallbackCreate = vi.fn();
    await expect(
      runAnalystWithFallback({
        messages: [{ role: "user", content: "Bad payload" }],
        systemPrompt: SYSTEM_PROMPT,
        tools: makeTestTools(),
        fetchFn: badReqFetch,
        geminiClient: { interactions: { create: fallbackCreate } },
      }),
    ).rejects.toThrow(AiUnavailableError);
    expect(fallbackCreate).not.toHaveBeenCalled();

    await expect(
      runAnalystWithFallback({
        messages: [],
        systemPrompt: SYSTEM_PROMPT,
        tools: makeTestTools(),
        fetchFn,
        geminiClient,
      }),
    ).rejects.toThrow(AiInputError);
  });

  it("4 & 5. executes multi-step analytics tools and requires explicit confirmation for create_task on both providers", async () => {
    // OpenRouter primary multi-step tool calling
    const openrouterFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    { id: "tc-1", type: "function", function: { name: "get_overview_metrics", arguments: "{}" } },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    { id: "tc-2", type: "function", function: { name: "create_task", arguments: '{"title":"Audit CAC","owner":"Meera"}' } },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ choices: [{ message: { content: "Task proposal ready for confirmation." } }] }),
          { status: 200 },
        ),
      );

    const orRes = await runAnalystWithFallback({
      messages: [{ role: "user", content: "Check metrics and propose task Audit CAC" }],
      systemPrompt: SYSTEM_PROMPT,
      tools: makeTestTools(),
      fetchFn: openrouterFetch,
    });

    expect(orRes.provider).toBe("openrouter");
    expect(orRes.fallback).toBe(false);
    expect(orRes.toolCalls).toHaveLength(2);
    expect(JSON.parse(String(openrouterFetch.mock.calls[0]?.[1]?.body)).max_tokens).toBe(4096);
    expect(JSON.parse(String(openrouterFetch.mock.calls[1]?.[1]?.body)).max_tokens).toBe(4096);
    expect(orRes.toolCalls[0].toolName).toBe("get_overview_metrics");
    expect((orRes.toolCalls[0].output as any).kpis.verifiedAttendees).toBe(1);
    expect((orRes.toolCalls[1].output as any).requiresConfirmation).toBe(true);
    expect((orRes.toolCalls[1].output as any).status).toBe("awaiting_confirmation");

    // Gemini fallback multi-step tool calling
    const geminiCreate = vi
      .fn()
      .mockResolvedValueOnce({
        id: "int-step-1",
        outputs: [
          { type: "function_call", id: "fc-1", name: "get_overview_metrics", arguments: {} },
          { type: "function_call", id: "fc-2", name: "create_task", arguments: { title: "Scale Paid Social" } },
        ],
      })
      .mockResolvedValueOnce({
        id: "int-step-2",
        outputs: [{ type: "text", text: "Prepared task proposal awaiting confirmation." }],
      });

    const gemRes = await runAnalystWithFallback({
      messages: [{ role: "user", content: "Check metrics and create a task" }],
      systemPrompt: SYSTEM_PROMPT,
      tools: makeTestTools(),
      fetchFn: vi.fn().mockResolvedValue(new Response("Rate limit", { status: 429 })),
      geminiClient: { interactions: { create: geminiCreate } },
    });

    expect(gemRes.provider).toBe("gemini");
    expect(gemRes.fallback).toBe(true);
    expect(gemRes.toolCalls).toHaveLength(2);
    expect(geminiCreate.mock.calls[1]?.[0]?.input).toEqual([
      {
        type: "function_result",
        call_id: "fc-1",
        name: "get_overview_metrics",
        result: expect.any(String),
      },
      {
        type: "function_result",
        call_id: "fc-2",
        name: "create_task",
        result: expect.any(String),
      },
    ]);
    expect(toGeminiInputSteps([{ role: "user", content: "Hi" }])).toEqual([
      { type: "user_input", content: [{ type: "text", text: "Hi" }] },
    ]);
    expect((gemRes.toolCalls[1].output as any).requiresConfirmation).toBe(true);
    expect((gemRes.toolCalls[1].output as any).status).toBe("awaiting_confirmation");
  });

  it("6. enforces per-user rate limit without affecting separate users", () => {
    const userA = `user-a-${Date.now()}`;
    const userB = `user-b-${Date.now()}`;
    expect(rateLimit(userA, 2, 60_000)).toBe(true);
    expect(rateLimit(userA, 2, 60_000)).toBe(true);
    expect(rateLimit(userA, 2, 60_000)).toBe(false);
    expect(rateLimit(userB, 2, 60_000)).toBe(true);
  });

  it("7. classifies errors, redacts secrets, and never exposes API keys to client", () => {
    const payDiag = classifyProviderError(
      Object.assign(new Error("This request requires more credits, or fewer max_tokens."), { status: 402 }),
    );
    expect(payDiag.category).toBe("payment_required");
    expect(payDiag.status).toBe(402);

    const diag = classifyProviderError(
      Object.assign(new Error("Invalid Bearer sk-or-v1-secret123 and AIzaSecretKey456"), { status: 401 }),
    );
    expect(diag.category).toBe("auth");
    expect(diag.safeMessage).not.toContain("sk-or-v1-secret123");
    expect(diag.safeMessage).not.toContain("AIzaSecretKey456");

    const status = aiConfigStatus();
    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain("sk-or-v1-test-openrouter-secret-key");
    expect(serialized).not.toContain("AIzaTestGeminiSecretKey");
    expect(status.defaultProvider).toBe("openrouter");
    expect(status.openrouter).toBe(true);
    expect(status.gemini).toBe(true);

    const chatSource = fs.readFileSync(path.join(process.cwd(), "src", "components", "chat.tsx"), "utf8");
    expect(chatSource).not.toMatch(/GEMINI_API_KEY|OPENROUTER_API_KEY|GOOGLE_GENERATIVE_AI_API_KEY/);
  });

  it("8. formats and resolves provider indicator labels accurately", () => {
    expect(formatProviderLabel("openrouter", "anthropic/claude-sonnet-4.6", false)).toBe(
      "OpenRouter — Primary (anthropic/claude-sonnet-4.6)",
    );
    expect(formatProviderLabel("gemini", "gemini-4-hydrogen", true)).toBe(
      "Gemini — Fallback (gemini-4-hydrogen)",
    );
    expect(formatProviderLabel("unavailable", null, false)).toBe("AI service unavailable");

    const def = {
      provider: "openrouter" as const,
      modelId: "anthropic/claude-sonnet-4.6",
      fallback: false,
      label: "OpenRouter — Primary (anthropic/claude-sonnet-4.6)",
    };
    const msgs = [
      {
        id: "m1",
        role: "assistant",
        parts: [
          {
            type: "data-provider",
            data: {
              provider: "gemini",
              modelId: "gemini-4-hydrogen",
              fallback: true,
              label: "Gemini — Fallback (gemini-4-hydrogen)",
            },
          },
          { type: "text", text: "Answer" },
        ],
      },
    ] as unknown as UIMessage[];

    expect(getLatestProviderIndicator(msgs, false, def).label).toBe("Gemini — Fallback (gemini-4-hydrogen)");
    expect(getLatestProviderIndicator(msgs, true, def).label).toBe("AI service unavailable");
  });
});
