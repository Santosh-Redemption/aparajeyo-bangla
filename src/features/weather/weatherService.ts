import { hc } from "hono/client";
import type { z } from "zod";
import type { WeatherApiApp } from "./api/app";
import { resolveWeatherApiBaseUrl } from "./constants";
import type { WeatherErrorCode } from "./contract/enums";
import {
  ADM2_PCODE_RE,
  WeatherApiErrorResponseSchema,
  type WeatherDistrictDetailResponse,
  WeatherDistrictDetailResponseSchema,
  type WeatherHealthResponse,
  WeatherHealthResponseSchema,
  type WeatherOverlayResponse,
  WeatherOverlayResponseSchema,
} from "./contract/schemas";
import {
  getStaticMockDistrictWeather,
  getStaticMockWeatherOverlay,
} from "./mockWeather";

/** `globalThis.fetch` and a Hono `app.fetch` both satisfy this signature. */
export type WeatherFetch = (request: Request) => Response | Promise<Response>;

export type WeatherClientErrorCode = WeatherErrorCode | "UPSTREAM_UNAVAILABLE";

export type WeatherDataSource = "live" | "stale" | "mock";

function warnWeatherFallback(message: string, detail?: unknown): void {
  if (typeof process !== "undefined" && process.env?.NODE_ENV === "production") return;
  if (detail !== undefined) {
    console.warn(`[weatherService] ${message}`, detail);
  } else {
    console.warn(`[weatherService] ${message}`);
  }
}

export class WeatherApiError extends Error {
  readonly status: number;
  readonly code: WeatherClientErrorCode;

  constructor(status: number, code: WeatherClientErrorCode, message: string) {
    super(message);
    this.name = "WeatherApiError";
    this.status = status;
    this.code = code;
  }
}

export type WeatherFallbackEvent =
  | {
      readonly kind: "stale";
      readonly url: string;
      readonly error: WeatherApiError;
    }
  | {
      readonly kind: "mock";
      readonly reason: "unconfigured" | "unreachable";
      readonly url?: string;
      readonly error?: WeatherApiError;
    };

export interface WeatherServiceOptions {
  /** Override API base URL. Omit to read `NEXT_PUBLIC_WEATHER_API_BASE_URL`; pass `null` or `""` to force mock mode. */
  readonly baseUrl?: string | null;
  readonly fetch?: WeatherFetch;
  /** Maximum ETag responses retained for `If-None-Match` revalidation and `stale-if-error` (default 64). */
  readonly cacheCapacity?: number;
  /** Total timeout budget in milliseconds across initial attempt + single GET retry (default 5000). */
  readonly timeoutMs?: number;
  /** Serve the 64-district static mock when `baseUrl` is unset or upstream is unreachable with cold cache (default true). */
  readonly allowMockFallback?: boolean;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly random?: () => number;
  readonly onStale?: (stale: { url: string; error: WeatherApiError }) => void;
  readonly onFallback?: (event: WeatherFallbackEvent) => void;
}

const DEFAULT_CACHE_CAPACITY = 64;
const DEFAULT_TIMEOUT_MS = 8000;
const BODILESS_STATUSES: ReadonlySet<number> = new Set([101, 103, 204, 205, 304]);

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function toApiError(
  res: Pick<Response, "status" | "json">,
): Promise<WeatherApiError> {
  const body = await res.json().catch(() => undefined);
  const parsed = WeatherApiErrorResponseSchema.safeParse(body);
  if (!parsed.success) {
    return new WeatherApiError(
      res.status,
      "INTERNAL_ERROR",
      `Weather API request failed with HTTP ${res.status}.`,
    );
  }
  return new WeatherApiError(
    res.status,
    parsed.data.error.code,
    parsed.data.error.message,
  );
}

function beforeAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
  });
}

async function exchange(send: WeatherFetch, request: Request): Promise<Response> {
  const res = await send(request);
  const body = BODILESS_STATUSES.has(res.status) ? null : await res.arrayBuffer();
  return new Response(body, { status: res.status, headers: res.headers });
}

function unavailable(err: unknown): WeatherApiError {
  if (err instanceof WeatherApiError) return err;
  const reason = err instanceof Error ? err.message : String(err);
  return new WeatherApiError(0, "UPSTREAM_UNAVAILABLE", `Weather API request failed: ${reason}`);
}

/**
 * Retries a GET network error or 5xx once within `timeoutMs`.
 * Non-GET requests are never retried. Unanswered requests reject with `UPSTREAM_UNAVAILABLE`.
 */
function withResilience(
  send: WeatherFetch,
  timeoutMs: number,
  sleepFn: (ms: number) => Promise<void>,
  randomFn: () => number,
): (request: Request) => Promise<Response> {
  return (request) => {
    const signal = AbortSignal.timeout(timeoutMs);
    const attempt = () => exchange(send, new Request(request, { signal, cache: "no-store" }));
    const withRetry = async () => {
      if (request.method !== "GET") return attempt();
      try {
        const res = await attempt();
        if (res.status < 500) return res;
      } catch {
        // Retry once below.
      }
      await sleepFn(200 + randomFn() * 200);
      signal.throwIfAborted();
      return attempt();
    };
    return beforeAbort(withRetry(), signal).catch((err: unknown) => {
      throw unavailable(err);
    });
  };
}

interface CacheEntry {
  readonly etag: string;
  readonly body: string;
}

const answerFromEntry = ({ body }: CacheEntry) =>
  new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });

/**
 * Bounded 64-entry LRU ETag transport:
 * - Sends `If-None-Match` on cached URLs and turns `304` into a `200` response while refreshing LRU order.
 * - Serves `stale-if-error` when a cached URL encounters a network error or `5xx`.
 */
function createEtagCacheTransport(
  send: (request: Request) => Promise<Response>,
  capacity: number,
  onStale: ((stale: { url: string; error: WeatherApiError }) => void) | undefined,
) {
  const entries = new Map<string, CacheEntry>();

  function store(url: string, entry: CacheEntry): void {
    if (capacity <= 0) return;
    entries.delete(url);
    entries.set(url, entry);
    for (const oldest of entries.keys()) {
      if (entries.size <= capacity) break;
      entries.delete(oldest);
    }
  }

  async function remember(url: string, res: Response): Promise<Response> {
    const etag = res.headers.get("ETag");
    if (res.status !== 200 || !etag) {
      entries.delete(url);
      return res;
    }
    const body = await res.text();
    store(url, { etag, body });
    return new Response(body, { status: res.status, headers: res.headers });
  }

  async function staleOr(
    url: string,
    entry: CacheEntry | undefined,
    failure: Response | WeatherApiError,
  ): Promise<Response> {
    if (!entry) {
      if (failure instanceof Response) return failure;
      throw failure;
    }
    const apiErr = failure instanceof Response ? await toApiError(failure) : failure;
    onStale?.({ url, error: apiErr });
    return answerFromEntry(entry);
  }

  return {
    async executeGet(request: Request): Promise<Response> {
      const { url } = request;
      const entry = entries.get(url);
      if (entry) request.headers.set("If-None-Match", entry.etag);

      let res: Response;
      try {
        res = await send(request);
      } catch (err) {
        return staleOr(url, entry, unavailable(err));
      }

      if (res.status >= 500) return staleOr(url, entry, res);
      if (res.status !== 304) return remember(url, res);

      if (entry) {
        store(url, entry);
        return answerFromEntry(entry);
      }

      const unconditional = new Request(request);
      unconditional.headers.delete("If-None-Match");
      return remember(url, await send(unconditional));
    },

    invalidate(url: string): void {
      entries.delete(url);
    },

    clear(): void {
      entries.clear();
    },

    size(): number {
      return entries.size;
    },
  };
}

function isUpstreamFailure(err: WeatherApiError): boolean {
  return (
    err.code === "UPSTREAM_UNAVAILABLE" ||
    err.code === "WEATHER_UNAVAILABLE" ||
    err.status === 0 ||
    err.status >= 500
  );
}

/**
 * Browser-safe typed Hono RPC client for the Aparajeyo Weather API (`port 8004`).
 * Features a 64-LRU ETag cache, bounded single-retry resilience, `stale-if-error`, and a
 * realistic 64-district static mock fallback when `NEXT_PUBLIC_WEATHER_API_BASE_URL` is unset or unreachable.
 */
export function createWeatherService(options: WeatherServiceOptions = {}) {
  const resolvedBase =
    options.baseUrl !== undefined
      ? options.baseUrl?.trim().replace(/\/+$/, "") || null
      : resolveWeatherApiBaseUrl();

  const send: WeatherFetch = options.fetch ?? ((request) => fetch(request));
  const cacheCapacity = options.cacheCapacity ?? DEFAULT_CACHE_CAPACITY;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const allowMockFallback = options.allowMockFallback ?? true;
  const nowFn = options.now ?? Date.now;
  const sleepFn = options.sleep ?? defaultSleep;
  const randomFn = options.random ?? Math.random;

  let currentSource: WeatherDataSource = "live";

  const notifyStale = (stale: { url: string; error: WeatherApiError }) => {
    currentSource = "stale";
    warnWeatherFallback(`Serving stale ETag cache for ${stale.url}:`, stale.error.message);
    options.onStale?.(stale);
    options.onFallback?.({ kind: "stale", url: stale.url, error: stale.error });
  };

  const resilientSend = withResilience(send, timeoutMs, sleepFn, randomFn);
  const etagCache = createEtagCacheTransport(resilientSend, cacheCapacity, notifyStale);

  const client =
    resolvedBase === null
      ? null
      : hc<WeatherApiApp>(resolvedBase, {
          fetch: (input: RequestInfo | URL, init?: RequestInit) => {
            const request = new Request(input, { ...init, cache: "no-store" });
            return request.method === "GET"
              ? etagCache.executeGet(request)
              : resilientSend(request);
          },
        });

  async function parseJson<T>(
    res: Pick<Response, "ok" | "status" | "json">,
    urlForInvalidation: string,
    schema: z.ZodType<T>,
  ): Promise<T> {
    if (!res.ok) {
      throw await toApiError(res);
    }
    let raw: unknown;
    try {
      raw = await res.json();
    } catch {
      etagCache.invalidate(urlForInvalidation);
      throw new WeatherApiError(res.status, "INTERNAL_ERROR", "Weather API returned malformed JSON.");
    }
    const checked = schema.safeParse(raw);
    if (!checked.success) {
      etagCache.invalidate(urlForInvalidation);
      const firstIssue = checked.error.issues[0];
      const issueDetail = firstIssue
        ? `${firstIssue.path.join(".") || "<root>"}: ${firstIssue.message}`
        : checked.error.message;
      warnWeatherFallback(`Contract validation failed for ${urlForInvalidation}: ${issueDetail}`, checked.error);
      throw new WeatherApiError(
        res.status,
        "INTERNAL_ERROR",
        `Weather API response failed contract validation (${issueDetail}).`,
      );
    }
    return checked.data;
  }

  return {
    /** Returns `true` when `NEXT_PUBLIC_WEATHER_API_BASE_URL` (or `baseUrl`) is configured. */
    isLiveConfigured(): boolean {
      return client !== null;
    },

    /** Returns `"live"`, `"stale"`, or `"mock"` reflecting the most recent overlay/district fetch. */
    getSource(): WeatherDataSource {
      return currentSource;
    },

    /** All 64 `ADM2_PCODE` district weather summaries + compact 24h `[precip, prob, temp, apparent, code]` tuples. */
    async getWeatherOverlay(): Promise<WeatherOverlayResponse> {
      if (client === null) {
        if (!allowMockFallback) {
          throw new WeatherApiError(
            0,
            "UPSTREAM_UNAVAILABLE",
            "NEXT_PUBLIC_WEATHER_API_BASE_URL is not configured.",
          );
        }
        currentSource = "mock";
        warnWeatherFallback("NEXT_PUBLIC_WEATHER_API_BASE_URL is unset; serving offline demo mock overlay.");
        options.onFallback?.({ kind: "mock", reason: "unconfigured" });
        return getStaticMockWeatherOverlay(nowFn());
      }

      const targetUrl = `${resolvedBase}/api/v1/weather/overlay`;
      try {
        currentSource = "live";
        const res = await client.api.v1.weather.overlay.$get();
        return await parseJson(res, targetUrl, WeatherOverlayResponseSchema);
      } catch (err) {
        const apiErr = unavailable(err);
        if (allowMockFallback && isUpstreamFailure(apiErr)) {
          currentSource = "mock";
          warnWeatherFallback(`Live API unreachable at ${targetUrl}; serving offline demo mock overlay:`, apiErr.message);
          options.onFallback?.({
            kind: "mock",
            reason: "unreachable",
            url: targetUrl,
            error: apiErr,
          });
          return getStaticMockWeatherOverlay(nowFn());
        }
        throw apiErr;
      }
    },

    /** Full 48h hourly series + structured bilingual verdict tokens for one `ADM2_PCODE` (`^BD\d{4}$`). */
    async getDistrictWeather(pcode: string): Promise<WeatherDistrictDetailResponse> {
      if (!ADM2_PCODE_RE.test(pcode)) {
        throw new WeatherApiError(
          400,
          "INVALID_DISTRICT",
          "District code must be a valid 6-character HDX COD-AB v03 ADM2_PCODE (^BD\\d{4}$).",
        );
      }

      if (client === null) {
        if (!allowMockFallback) {
          throw new WeatherApiError(
            0,
            "UPSTREAM_UNAVAILABLE",
            "NEXT_PUBLIC_WEATHER_API_BASE_URL is not configured.",
          );
        }
        const mock = getStaticMockDistrictWeather(pcode, nowFn());
        if (mock === null) {
          throw new WeatherApiError(
            404,
            "DISTRICT_NOT_FOUND",
            `No Bangladesh district weather summary found for ${pcode}.`,
          );
        }
        currentSource = "mock";
        warnWeatherFallback(`NEXT_PUBLIC_WEATHER_API_BASE_URL is unset; serving offline demo mock for ${pcode}.`);
        options.onFallback?.({ kind: "mock", reason: "unconfigured" });
        return mock;
      }

      const encoded = encodeURIComponent(pcode);
      const targetUrl = `${resolvedBase}/api/v1/weather/districts/${encoded}`;
      try {
        currentSource = "live";
        const res = await client.api.v1.weather.districts[":pcode"].$get({
          param: { pcode: encoded },
        });
        return await parseJson(res, targetUrl, WeatherDistrictDetailResponseSchema);
      } catch (err) {
        const apiErr = unavailable(err);
        if (allowMockFallback && isUpstreamFailure(apiErr)) {
          const mock = getStaticMockDistrictWeather(pcode, nowFn());
          if (mock === null) {
            throw new WeatherApiError(
              404,
              "DISTRICT_NOT_FOUND",
              `No Bangladesh district weather summary found for ${pcode}.`,
            );
          }
          currentSource = "mock";
          warnWeatherFallback(`Live API unreachable at ${targetUrl}; serving offline demo mock for ${pcode}:`, apiErr.message);
          options.onFallback?.({
            kind: "mock",
            reason: "unreachable",
            url: targetUrl,
            error: apiErr,
          });
          return mock;
        }
        throw apiErr;
      }
    },

    /** Direct health check (`GET /api/v1/weather/health`, never cached and never mocked). */
    async getWeatherHealth(): Promise<WeatherHealthResponse> {
      if (client === null) {
        throw new WeatherApiError(
          0,
          "UPSTREAM_UNAVAILABLE",
          "NEXT_PUBLIC_WEATHER_API_BASE_URL is not configured.",
        );
      }
      const res = await resilientSend(
        new Request(`${resolvedBase}/api/v1/weather/health`, {
          method: "GET",
          cache: "no-store",
        }),
      );
      if (res.status !== 200 && res.status !== 503) {
        throw await toApiError(res);
      }
      return WeatherHealthResponseSchema.parse(await res.json());
    },

    /** Clears the instance's 64-LRU ETag cache. */
    clearCache(): void {
      etagCache.clear();
    },

    /** Current number of cached ETag entries (up to `cacheCapacity`, default 64). */
    cacheSize(): number {
      return etagCache.size();
    },
  };
}

export type WeatherService = ReturnType<typeof createWeatherService>;
