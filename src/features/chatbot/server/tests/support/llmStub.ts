// A scripted stand-in for the Gemini and Groq HTTP APIs (ADR-0010: only external LLM HTTP and raw
// network faults are mocked). Each provider call takes the next reply from its queue; a call with
// an empty queue fails the test. Replies follow the providers' documented wire formats.
import { gemini } from "../../llm/gemini";
import { groq } from "../../llm/groq";
import type { Fetch } from "../../llm/http";
import { providerLlm } from "../../llm/providers";
import type { Logger } from "../../log";

export type Provider = "gemini" | "groq";
export type Stage = "plan" | "compose";

export type Reply =
  /** A non-streaming HTTP response. `body` is sent as JSON, a string as is. */
  | { status: number; body?: unknown }
  /** 200 text/event-stream: each `data` line, then `then` (default: the stream ends). */
  | { sse: string[]; then?: "end" | "error" | "stall" }
  /** Never answers; rejects when the request is aborted. */
  | "stall"
  /** A raw network fault: fetch rejects. */
  | "network_error";

export interface StubCall {
  provider: Provider;
  stage: Stage;
  url: string;
  headers: Record<string, string>;
  body: Record<string, any>;
}

type Script = Partial<Record<Provider, Partial<Record<Stage, Reply[]>>>>;

const usage = { in: 100, out: 20 };

/* Gemini (generateContent / streamGenerateContent?alt=sse) ---------------------------------- */

export function geminiPlan(plan: unknown, raw?: string): Reply {
  return {
    status: 200,
    body: {
      candidates: [{ content: { role: "model", parts: [{ text: raw ?? JSON.stringify(plan) }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: usage.in, candidatesTokenCount: usage.out, totalTokenCount: usage.in + usage.out },
    },
  };
}

export function geminiStream(chunks: string[], then?: "end" | "error" | "stall"): Reply {
  const data = chunks.map((text, i) =>
    JSON.stringify({
      candidates: [{ content: { role: "model", parts: [{ text }] }, ...(i === chunks.length - 1 ? { finishReason: "STOP" } : {}) }],
      ...(i === chunks.length - 1 && then !== "error" && then !== "stall"
        ? { usageMetadata: { promptTokenCount: 800, candidatesTokenCount: 30, thoughtsTokenCount: 5 } }
        : {}),
    }),
  );
  return { sse: data, then };
}

/* Groq (OpenAI-compatible /chat/completions) -------------------------------------------------- */

export function groqPlan(plan: unknown, raw?: string): Reply {
  return {
    status: 200,
    body: {
      choices: [{ index: 0, message: { role: "assistant", content: raw ?? JSON.stringify(plan) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 120, completion_tokens: 25, total_tokens: 145 },
    },
  };
}

export function groqStream(chunks: string[], then?: "end" | "error" | "stall"): Reply {
  const data = chunks.map((content) => JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: null }] }));
  if (then === "error" || then === "stall") return { sse: data, then };
  data.push(
    JSON.stringify({
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      x_groq: { id: "req_test", usage: { prompt_tokens: 900, completion_tokens: 40, total_tokens: 940 } },
    }),
    "[DONE]",
  );
  return { sse: data, then };
}

/* The stub ------------------------------------------------------------------------------------- */

function whoIs(url: string, body: Record<string, any>): { provider: Provider; stage: Stage } {
  if (url.startsWith("https://generativelanguage.googleapis.com/")) {
    return { provider: "gemini", stage: url.includes(":streamGenerateContent") ? "compose" : "plan" };
  }
  if (url.startsWith("https://api.groq.com/")) return { provider: "groq", stage: body.stream ? "compose" : "plan" };
  throw new Error(`unexpected fetch: ${url}`);
}

const aborted = (signal: AbortSignal | null | undefined) =>
  signal?.reason instanceof Error ? signal.reason : new DOMException("The operation was aborted.", "AbortError");

function untilAborted(signal: AbortSignal | null | undefined): Promise<never> {
  return new Promise((_, reject) => {
    if (signal?.aborted) return reject(aborted(signal));
    signal?.addEventListener("abort", () => reject(aborted(signal)), { once: true });
  });
}

function sseResponse(reply: Extract<Reply, { sse: string[] }>, signal: AbortSignal | null | undefined): Response {
  const encoder = new TextEncoder();
  let sent = 0;
  // Events go out one per pull; a fault comes after they have been read (erroring a stream drops its queue).
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (sent < reply.sse.length) {
        controller.enqueue(encoder.encode(`data: ${reply.sse[sent++]}\r\n\r\n`));
      } else if (reply.then === "error") {
        await new Promise((resolve) => setTimeout(resolve, 10));
        controller.error(new TypeError("network connection lost"));
      } else if (reply.then === "stall") {
        await untilAborted(signal).catch((err) => controller.error(err));
      } else {
        controller.close();
      }
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

export function llmStub(script: Script) {
  const calls: StubCall[] = [];
  const fetch: Fetch = async (url, init) => {
    const body = JSON.parse(String(init.body ?? "{}"));
    const who = whoIs(url, body);
    calls.push({ ...who, url, headers: Object.fromEntries(new Headers(init.headers).entries()), body });
    const reply = script[who.provider]?.[who.stage]?.shift();
    if (reply === undefined) throw new Error(`no scripted reply left for ${who.provider} ${who.stage}`);
    if (reply === "stall") return untilAborted(init.signal);
    if (reply === "network_error") throw new TypeError("fetch failed");
    if ("sse" in reply) return sseResponse(reply, init.signal);
    const text = typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body ?? { error: { message: "stub" } });
    return new Response(text, { status: reply.status, headers: { "content-type": "application/json" } });
  };
  const callsTo = (provider: Provider, stage: Stage) => calls.filter((c) => c.provider === provider && c.stage === stage);
  return { fetch, calls, callsTo };
}

/** A Plan as the providers return it: every field present (strict structured output). */
export function wirePlan(fields: Record<string, unknown>) {
  return {
    intents: [],
    places: [],
    help_topic: null,
    food: null,
    news: null,
    alerts: null,
    time_range: null,
    unsupported_domain: null,
    is_banglish: false,
    clarify: null,
    ...fields,
  };
}

/** The production chain (Gemini, then Groq, with the ADR-0007 default models) on a stubbed fetch. */
export function stubbedProviderLlm(script: Script, logger: Logger = { warn() {} }) {
  const stub = llmStub(script);
  const llm = providerLlm({
    chain: [
      {
        provider: gemini({ apiKey: "test-gemini-key", fetch: stub.fetch }),
        plannerModel: "gemini-3.5-flash-lite",
        composerModel: "gemini-3.5-flash-lite",
      },
      {
        provider: groq({ apiKey: "test-groq-key", fetch: stub.fetch }),
        plannerModel: "openai/gpt-oss-20b",
        composerModel: "openai/gpt-oss-120b",
      },
    ],
    // The real limits are 4 s and 6 s; the stub's stalls only end when a request is aborted.
    timeouts: { plannerMs: 60, composerFirstTokenMs: 60, composerIdleMs: 60 },
    logger,
  });
  return { stub, llm };
}
