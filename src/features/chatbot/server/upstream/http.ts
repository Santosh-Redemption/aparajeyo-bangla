// What the Food, News and Alerts HTTP adapters share: the typed upstream error Retrieval catches per
// Port (ticket 0014: partial failures degrade, they don't fail the turn) and one GET with a tight
// timeout. Thin fetch only. An upstream's response body is never read into an error or a log: it
// could carry internals, and nothing in it is the user's business.

/** The slice of fetch the adapters use; tests inject a stub (ADR-0010: no live calls in CI). */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export type UpstreamDomain = "food" | "news" | "alerts";

/** A Port's upstream failed: a non-2xx status, a timeout, a network fault or an unreadable body. */
export class UpstreamError extends Error {
  constructor(
    readonly domain: UpstreamDomain,
    reason: string,
    readonly status: number | null = null,
  ) {
    super(`${domain} upstream: ${reason}`);
    this.name = "UpstreamError";
  }
}

/** Retrieval's budget per upstream call: one slow service can't stall the whole turn. */
export const DEFAULT_UPSTREAM_TIMEOUT_MS = 3_000;

export interface UpstreamOptions {
  /** e.g. https://food-api.onrender.com; a trailing slash is fine. */
  baseUrl: string;
  fetch?: Fetch;
  timeoutMs?: number;
}

/** GETs `path` with `query` (absent values left out) and returns the parsed JSON and the headers. */
export async function getJson(
  domain: UpstreamDomain,
  options: UpstreamOptions,
  path: string,
  query: Record<string, string | undefined> = {},
): Promise<{ body: unknown; headers: Headers }> {
  const url = new URL(path, options.baseUrl.endsWith("/") ? options.baseUrl : `${options.baseUrl}/`);
  for (const [key, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(key, value);

  const fetch = options.fetch ?? globalThis.fetch;
  const signal = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url.toString(), { method: "GET", headers: { accept: "application/json" }, signal });
  } catch (err) {
    throw new UpstreamError(domain, signal.aborted ? "timeout" : `network: ${err instanceof Error ? err.name : "error"}`);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new UpstreamError(domain, `HTTP ${res.status}`, res.status);
  }
  try {
    return { body: await res.json(), headers: res.headers };
  } catch {
    throw new UpstreamError(domain, signal.aborted ? "timeout" : "unreadable response body", res.status);
  }
}

/** A list parameter as the upstreams take it: comma-separated, absent when empty. */
export const commaList = (values: readonly string[] | undefined) => (values?.length ? values.join(",") : undefined);
