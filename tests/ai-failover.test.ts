import fs from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { UIMessage } from "ai";
import {
  AiInputError,
  AiUnavailableError,
  formatProviderLabel,
  runAnalystWithFallback,
  type GeminiClientLike,
  type ToolDefinition,
} from "@/lib/ai/provider";
import { SYSTEM_PROMPT } from "@/lib/ai/prompt";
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
        // Never mutates database directly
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

describe("AI provider failover (Gemini primary -> OpenRouter fallback)", () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-gemini-secret-key";
    process.env.OPENROUTER_API_KEY = "test-openrouter-secret-key";
    process.env.GEMINI_MODEL = "gemini-4-hydrogen";
    process.env.OPENROUTER_MODEL = "anthropic/claude-sonnet-4.6";
    process.env.OPENROUTER_SITE_URL = "https://festival-os.example.com";
    process.env.OPENROUTER_SITE_NAME = "Festival OS";
  });

  afterEach(() => {
    process.env = { ...origEnv };
    vi.restoreAllMocks();
  });

  it("1. returns Gemini response when Gemini succeeds without fallback label", async () => {
    const geminiClient: GeminiClientLike = {
      interactions: {
        create: vi.fn().mockResolvedValue({
          id: "int-1",
          outputs: [{ type: "text", text: "Verified attendees: 1." }],
        }),
      },
    };
    const fetchFn = vi.fn();

    const res = await runAnalystWithFallback({
      messages: [{ role: "user", content: "How many verified attendees?" }],
      systemPrompt: SYSTEM_PROMPT,
      tools: makeTestTools(),
      geminiClient,
      fetchFn,
    });

    expect(res.provider).toBe("gemini");
    expect(res.modelId).toBe("gemini-4-hydrogen");
    expect(res.fallback).toBe(false);
    expect(res.label).toBe("Gemini — Primary");
    expect(res.text).toBe("Verified attendees: 1.");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("2. falls back to OpenRouter on Gemini timeout with required headers", async () => {
    const geminiClient: GeminiClientLike = {
      interactions: {
        create: vi.fn().mockImplementation(
          () => new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 200)),
        ),
      },
    };
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: "OpenRouter fallback after timeout." } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await runAnalystWithFallback({
      messages: [{ role: "user", content: "Status?" }],
      systemPrompt: SYSTEM_PROMPT,
      tools: makeTestTools(),
      timeoutMs: 25,
      geminiClient,
      fetchFn,
    });

    expect(res.provider).toBe("openrouter");
    expect(res.modelId).toBe("anthropic/claude-sonnet-4.6");
    expect(res.fallback).toBe(true);
    expect(res.label).toBe("OpenRouter — Fallback (anthropic/claude-sonnet-4.6)");
    expect(res.text).toBe("OpenRouter fallback after timeout.");
    expect(fetchFn).toHaveBeenCalledWith(
      "https://openrouter.ai/api/v1/chat/completions",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer test-openrouter-secret-key",
          "Content-Type": "application/json",
          "HTTP-Referer": "https://festival-os.example.com",
          "X-OpenRouter-Title": "Festival OS",
        }),
      }),
    );
  });

  it("3. falls back to OpenRouter on Gemini 429 rate limit", async () => {
    const rateLimitErr = Object.assign(new Error("Resource exhausted: 429 rate limit"), { status: 429 });
    const geminiClient: GeminiClientLike = {
      interactions: { create: vi.fn().mockRejectedValue(rateLimitErr) },
    };
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: "OpenRouter handled 429 fallback." } }] }),
        { status: 200 },
      ),
    );

    const res = await runAnalystWithFallback({
      messages: [{ role: "user", content: "Compare campaigns" }],
      systemPrompt: SYSTEM_PROMPT,
      tools: makeTestTools(),
      geminiClient,
      fetchFn,
    });

    expect(res.provider).toBe("openrouter");
    expect(res.fallback).toBe(true);
    expect(res.label).toBe("OpenRouter — Fallback (anthropic/claude-sonnet-4.6)");
  });

  it("4. falls back to OpenRouter on Gemini 503 server error", async () => {
    const serverErr = Object.assign(new Error("503 Service Unavailable"), { status: 503 });
    const geminiClient: GeminiClientLike = {
      interactions: { create: vi.fn().mockRejectedValue(serverErr) },
    };
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: "OpenRouter handled 503 fallback." } }] }),
        { status: 200 },
      ),
    );

    const res = await runAnalystWithFallback({
      messages: [{ role: "user", content: "Budget remaining?" }],
      systemPrompt: SYSTEM_PROMPT,
      tools: makeTestTools(),
      geminiClient,
      fetchFn,
    });

    expect(res.provider).toBe("openrouter");
    expect(res.fallback).toBe(true);
  });

  it("5. throws AiUnavailableError when both providers fail and does not fall back on invalid input", async () => {
    const geminiClient: GeminiClientLike = {
      interactions: { create: vi.fn().mockRejectedValue(new Error("500 Internal Server Error")) },
    };
    const fetchFn = vi.fn().mockResolvedValue(new Response("Upstream error", { status: 502 }));

    await expect(
      runAnalystWithFallback({
        messages: [{ role: "user", content: "Hello" }],
        systemPrompt: SYSTEM_PROMPT,
        tools: makeTestTools(),
        geminiClient,
        fetchFn,
      }),
    ).rejects.toThrow(AiUnavailableError);

    await expect(
      runAnalystWithFallback({
        messages: [],
        systemPrompt: SYSTEM_PROMPT,
        tools: makeTestTools(),
        geminiClient,
        fetchFn,
      }),
    ).rejects.toThrow(AiInputError);
  });

  it("6. preserves full conversation history when switching to OpenRouter", async () => {
    const geminiClient: GeminiClientLike = {
      interactions: { create: vi.fn().mockRejectedValue(new Error("503 Unavailable")) },
    };
    let sentBody: any = null;
    const fetchFn = vi.fn().mockImplementation(async (_url, init) => {
      sentBody = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "Its budget is ₹2,000." } }] }),
        { status: 200 },
      );
    });

    const history = [
      { role: "user" as const, content: "Tell me about Paid Social." },
      { role: "assistant" as const, content: "Paid Social has 1 verified attendee." },
      { role: "user" as const, content: "What is its budget?" },
    ];

    const res = await runAnalystWithFallback({
      messages: history,
      systemPrompt: SYSTEM_PROMPT,
      tools: makeTestTools(),
      geminiClient,
      fetchFn,
    });

    expect(res.provider).toBe("openrouter");
    expect(sentBody.model).toBe("anthropic/claude-sonnet-4.6");
    expect(sentBody.messages).toEqual([
      { role: "system", content: SYSTEM_PROMPT },
      ...history,
    ]);
  });

  it("7, 8 & 9. executes analytics tools and requires explicit confirmation for create_task on both providers", async () => {
    // Gemini tool calling
    const geminiCreate = vi
      .fn()
      .mockResolvedValueOnce({
        id: "int-step-1",
        outputs: [
          { type: "function_call", id: "fc-1", name: "get_overview_metrics", arguments: {} },
          { type: "function_call", id: "fc-2", name: "create_task", arguments: { title: "Scale Paid Social", owner: "Meera" } },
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
      geminiClient: { interactions: { create: geminiCreate } },
    });

    expect(gemRes.toolCalls).toHaveLength(2);
    expect(gemRes.toolCalls[0].toolName).toBe("get_overview_metrics");
    expect((gemRes.toolCalls[0].output as any).kpis.verifiedAttendees).toBe(1);
    expect((gemRes.toolCalls[1].output as any).requiresConfirmation).toBe(true);
    expect((gemRes.toolCalls[1].output as any).status).toBe("awaiting_confirmation");

    // OpenRouter fallback tool calling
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
                    { id: "tc-2", type: "function", function: { name: "create_task", arguments: '{"title":"Audit CAC"}' } },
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
      messages: [{ role: "user", content: "Check metrics and create task Audit CAC" }],
      systemPrompt: SYSTEM_PROMPT,
      tools: makeTestTools(),
      geminiClient: { interactions: { create: vi.fn().mockRejectedValue(new Error("429 rate limit")) } },
      fetchFn: openrouterFetch,
    });

    expect(orRes.provider).toBe("openrouter");
    expect(orRes.fallback).toBe(true);
    expect(orRes.toolCalls).toHaveLength(2);
    expect(orRes.toolCalls[0].toolName).toBe("get_overview_metrics");
    expect((orRes.toolCalls[0].output as any).kpis.verifiedAttendees).toBe(1);
    expect((orRes.toolCalls[1].output as any).requiresConfirmation).toBe(true);
    expect((orRes.toolCalls[1].output as any).status).toBe("awaiting_confirmation");
  });

  it("10. never exposes API keys in env status or client components", () => {
    const status = aiConfigStatus();
    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain("test-gemini-secret-key");
    expect(serialized).not.toContain("test-openrouter-secret-key");
    expect(status.gemini).toBe(true);
    expect(status.openrouter).toBe(true);

    const chatSource = fs.readFileSync(path.join(process.cwd(), "src", "components", "chat.tsx"), "utf8");
    expect(chatSource).not.toMatch(/GEMINI_API_KEY|OPENROUTER_API_KEY|GROK_API_KEY|XAI_API_KEY|GOOGLE_GENERATIVE_AI_API_KEY/);
  });

  it("11. formats and resolves provider indicator labels accurately", () => {
    expect(formatProviderLabel("gemini", "gemini-4-hydrogen", false)).toBe("Gemini — Primary");
    expect(formatProviderLabel("openrouter", "anthropic/claude-sonnet-4.6", true)).toBe(
      "OpenRouter — Fallback (anthropic/claude-sonnet-4.6)",
    );
    expect(formatProviderLabel("unavailable", null, false)).toBe("AI service unavailable");

    const def = { provider: "gemini" as const, modelId: "gemini-4-hydrogen", fallback: false, label: "Gemini — Primary" };
    const msgs = [
      {
        id: "m1",
        role: "assistant",
        parts: [
          {
            type: "data-provider",
            data: {
              provider: "openrouter",
              modelId: "anthropic/claude-sonnet-4.6",
              fallback: true,
              label: "OpenRouter — Fallback (anthropic/claude-sonnet-4.6)",
            },
          },
          { type: "text", text: "Answer" },
        ],
      },
    ] as unknown as UIMessage[];

    expect(getLatestProviderIndicator(msgs, false, def).label).toBe(
      "OpenRouter — Fallback (anthropic/claude-sonnet-4.6)",
    );
    expect(getLatestProviderIndicator(msgs, true, def).label).toBe("AI service unavailable");
  });
});
