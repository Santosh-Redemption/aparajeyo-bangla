// What the Gemini and Groq adapters share: the provider seam, its error type and the HTTP/SSE
// plumbing. Thin fetch only: no provider SDKs, no Vercel AI SDK (ADR-0007).
import type { LlmUsage } from "./port";

/** The slice of fetch the adapters use; tests inject a stub (ADR-0010: no live LLM calls in CI). */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface ProviderRequest {
  system: string;
  user: string;
  model: string;
  signal: AbortSignal;
}

/** One provider's two call shapes. The fallback chain (providers.ts) owns timeouts and retries. */
export interface LlmProvider {
  readonly name: "gemini" | "groq";
  /** One structured-output call: the raw JSON text, unvalidated. */
  json(request: ProviderRequest & { schemaName: string; schema: Record<string, unknown> }): Promise<{ text: string; usage: LlmUsage }>;
  /** One streamed text call: yields text pieces and returns the usage. The request starts on the first next(). */
  stream(request: ProviderRequest): AsyncGenerator<string, LlmUsage>;
}

/**
 * A provider call that failed. `retryable`: HTTP 429/5xx, a timeout or a network fault, which the next
 * provider may survive (ADR-0007). Other statuses (400, 401, 404…) are our bug or config: no fallback.
 * Never carries the response body (it could echo the prompt).
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export const ZERO_USAGE: LlmUsage = { input_tokens: 0, output_tokens: 0 };

async function post(fetch: Fetch, url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal) {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    throw fault(err, signal);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new ProviderError(`HTTP ${res.status}`, res.status === 429 || res.status >= 500, res.status);
  }
  return res;
}

/** A thrown fetch or body read as a ProviderError: the abort's own reason (a timeout), else a network fault. */
export function fault(err: unknown, signal: AbortSignal): ProviderError {
  if (err instanceof ProviderError) return err;
  if (signal.aborted && signal.reason instanceof ProviderError) return signal.reason;
  return new ProviderError(`network: ${err instanceof Error ? err.name : "error"}`, true);
}

export async function postJson(
  fetch: Fetch,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
): Promise<any> {
  const res = await post(fetch, url, headers, body, signal);
  try {
    return await res.json();
  } catch (err) {
    throw signal.aborted ? fault(err, signal) : new ProviderError("unreadable response body", true, res.status);
  }
}

/** POSTs and yields each SSE event's data; `[DONE]` ends the stream. */
export async function* postSse(
  fetch: Fetch,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
): AsyncGenerator<string> {
  const res = await post(fetch, url, { accept: "text/event-stream", ...headers }, body, signal);
  if (!res.body) throw new ProviderError("empty stream", true, res.status);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffered = "";
  try {
    while (true) {
      let chunk: Awaited<ReturnType<typeof reader.read>>;
      try {
        chunk = await reader.read();
      } catch (err) {
        throw fault(err, signal);
      }
      if (chunk.done) break;
      buffered += chunk.value;
      const events = buffered.split(/\r?\n\r?\n/);
      buffered = events.pop()!;
      for (const event of events) {
        const data = event
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).replace(/^ /, ""))
          .join("\n");
        if (data === "[DONE]") return;
        if (data) yield data;
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

/** Parses one SSE data payload; a provider's in-stream error object becomes a ProviderError. */
export function parseEvent(data: string): any {
  let event: any;
  try {
    event = JSON.parse(data);
  } catch {
    throw new ProviderError("unreadable stream event", true);
  }
  if (event?.error) {
    const status = Number(event.error.code ?? event.error.status_code);
    const known = Number.isInteger(status) && status >= 400;
    throw new ProviderError("error in stream", !known || status === 429 || status >= 500, known ? status : null);
  }
  return event;
}
