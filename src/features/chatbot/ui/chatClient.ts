// POST /api/v1/chat over fetch, as one async stream of typed events (contract §2–§4, §7).
// Pre-stream JSON errors, network faults and streams that end early all become one `error` event,
// so the panel handles every failure in one place.
import type { ChatRequest, ChatSseEvent, DoneEventData, Source } from "../contract/schemas";
import { parseSse } from "./sse";

export type ChatErrorCode = "bad_request" | "rate_limited" | "busy" | "upstream_down" | "internal";

export type ChatStreamEvent =
  | Exclude<ChatSseEvent, { event: "error" }>
  | { event: "error"; data: { code: ChatErrorCode; retry_after_s?: number } };

export type { ChatRequest, DoneEventData, Source };

const KNOWN = new Set(["status", "sources", "delta", "replace", "done", "error"]);
const ERROR_CODES = new Set<ChatErrorCode>(["bad_request", "rate_limited", "busy", "upstream_down", "internal"]);

export interface StreamChatOptions {
  baseUrl: string;
  request: ChatRequest;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export function joinUrl(baseUrl: string, path: string): string {
  return baseUrl.replace(/\/+$/, "") + path;
}

export async function* streamChat(opts: StreamChatOptions): AsyncGenerator<ChatStreamEvent> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchImpl(joinUrl(opts.baseUrl, "/api/v1/chat"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify(opts.request),
      signal: opts.signal,
    });
  } catch {
    if (!opts.signal?.aborted) yield upstreamDown();
    return;
  }

  const contentType = res.headers.get("Content-Type") ?? "";
  if (!res.ok || !contentType.includes("text/event-stream") || !res.body) {
    yield { event: "error", data: await preStreamError(res) };
    return;
  }

  try {
    for await (const raw of parseSse(res.body)) {
      if (!KNOWN.has(raw.event)) continue; // §7.1: new event types may be added
      const event = raw as ChatStreamEvent;
      if (event.event === "error") {
        yield { event: "error", data: { code: toCode((raw.data as { code?: unknown })?.code) } };
        return;
      }
      yield event;
      if (event.event === "done") return;
    }
  } catch {
    // The connection dropped mid-stream (or was aborted).
  }
  if (!opts.signal?.aborted) yield upstreamDown(); // §7.2: ended without done or error
}

function upstreamDown(): ChatStreamEvent {
  return { event: "error", data: { code: "upstream_down" } };
}

function toCode(code: unknown): ChatErrorCode {
  return typeof code === "string" && ERROR_CODES.has(code as ChatErrorCode) ? (code as ChatErrorCode) : "internal";
}

async function preStreamError(res: Response): Promise<{ code: ChatErrorCode; retry_after_s?: number }> {
  let body: { error?: { code?: unknown; retry_after_s?: unknown } } | undefined;
  try {
    body = await res.json();
  } catch {
    body = undefined;
  }
  const fallback: ChatErrorCode =
    res.status === 429 ? "rate_limited" : res.status === 503 ? "busy" : res.status === 400 ? "bad_request" : "internal";
  const code = body?.error?.code === undefined ? fallback : toCode(body.error.code);
  const header = Number(res.headers.get("Retry-After"));
  const retry = typeof body?.error?.retry_after_s === "number" ? body.error.retry_after_s : header > 0 ? header : undefined;
  return retry === undefined ? { code } : { code, retry_after_s: retry };
}
