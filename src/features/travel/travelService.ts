import { hc } from "hono/client";
import { z } from "zod";
import type { TravelApiApp } from "./api/app";
import { getTravelApiBaseUrl } from "./constants";
import {
  PINS_LIMIT_MAX,
  PINS_LIMIT_MIN,
  SEARCH_LIMIT_MAX,
  SEARCH_LIMIT_MIN,
  TRAVEL_CATEGORIES,
  TRAVEL_PIN_SORTS,
  TRAVEL_SEARCH_SORTS,
  TRAVEL_SEASONS,
} from "./contract/enums";
import {
  ApiErrorResponseSchema,
  TravelPinDetailSchema,
  TravelPinsFeatureCollectionSchema,
  TravelSearchResponseSchema,
} from "./contract/schemas";
import type {
  TravelCategory,
  TravelErrorCode,
  TravelPinDetail,
  TravelPinSort,
  TravelPinsFeatureCollection,
  TravelSearchResponse,
  TravelSearchSort,
  TravelSeason,
} from "./types";

/** `globalThis.fetch` and a Hono `app.fetch` both satisfy this signature. */
export type TravelFetch = (request: Request) => Response | Promise<Response>;

export type TravelClientErrorCode = TravelErrorCode | "UPSTREAM_UNAVAILABLE";

export interface TravelStaleFallbackInfo {
  readonly key: string;
  readonly error: TravelServiceError;
}

export interface TravelServiceOptions {
  readonly baseUrl?: string;
  readonly fetch?: TravelFetch;
  readonly maxCacheEntries?: number;
  readonly timeoutMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly random?: () => number;
  readonly onStaleFallback?: (info: TravelStaleFallbackInfo) => void;
}

export interface TravelPinsFilter {
  readonly districtId?: string;
  readonly bbox?: string;
  readonly categories?: readonly TravelCategory[];
  readonly seasons?: readonly TravelSeason[];
  readonly hasVideo?: boolean;
  readonly sort?: TravelPinSort;
  readonly limit?: number;
}

export interface TravelSearchFilter {
  readonly q?: string;
  readonly districtId?: string;
  readonly upazilaId?: string;
  readonly categories?: readonly TravelCategory[];
  readonly seasons?: readonly TravelSeason[];
  readonly sort?: TravelSearchSort;
  readonly limit?: number;
}

export class TravelServiceError extends Error {
  readonly code: TravelClientErrorCode;
  readonly status: number;
  readonly retryAfterSeconds?: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: TravelClientErrorCode,
    status: number,
    message: string,
    options?: {
      readonly retryAfterSeconds?: number;
      readonly details?: Record<string, unknown>;
    },
  ) {
    super(message);
    this.name = "TravelServiceError";
    this.code = code;
    this.status = status;
    if (options?.retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = options.retryAfterSeconds;
    }
    if (options?.details !== undefined) {
      this.details = options.details;
    }
  }
}

const DEFAULT_MAX_CACHE_ENTRIES = 64;
const DEFAULT_TIMEOUT_MS = 8000;
const BODILESS_STATUSES: ReadonlySet<number> = new Set([
  101, 103, 204, 205, 304,
]);

const CategoriesSchema = z.array(z.enum(TRAVEL_CATEGORIES)).min(1).optional();
const SeasonsSchema = z.array(z.enum(TRAVEL_SEASONS)).min(1).optional();
const PinSortSchema = z.enum(TRAVEL_PIN_SORTS).optional();
const PinLimitSchema = z
  .number()
  .int()
  .min(PINS_LIMIT_MIN)
  .max(PINS_LIMIT_MAX)
  .optional();
const SearchSortSchema = z.enum(TRAVEL_SEARCH_SORTS).optional();
const SearchLimitSchema = z
  .number()
  .int()
  .min(SEARCH_LIMIT_MIN)
  .max(SEARCH_LIMIT_MAX)
  .optional();

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function computeJitteredRetryDelayMs(random: () => number): number {
  const sample = Math.min(0.999999, Math.max(0, random()));
  return 200 + Math.floor(sample * 200);
}

function beforeAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", onAbort));
    if (signal.aborted) {
      onAbort();
    } else {
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}

async function exchange(send: TravelFetch, request: Request): Promise<Response> {
  const res = await send(request);
  const body = BODILESS_STATUSES.has(res.status) ? null : await res.arrayBuffer();
  return new Response(body, { status: res.status, headers: res.headers });
}

function toUnavailableError(err: unknown): TravelServiceError {
  if (err instanceof TravelServiceError) return err;
  const reason = err instanceof Error ? err.message : String(err);
  return new TravelServiceError(
    "UPSTREAM_UNAVAILABLE",
    0,
    `Travel API request failed: ${reason}`,
  );
}

async function toServiceError(
  res: Pick<Response, "status" | "json" | "headers">,
): Promise<TravelServiceError> {
  const parsedJson: unknown = await res.json().catch(() => undefined);
  const envelope = ApiErrorResponseSchema.safeParse(parsedJson);
  if (!envelope.success) {
    return new TravelServiceError(
      "INTERNAL_ERROR",
      res.status,
      `Travel API request failed with HTTP ${res.status}.`,
    );
  }
  const rawRetryAfter = res.headers.get("Retry-After");
  const retryAfter =
    rawRetryAfter !== null ? Number(rawRetryAfter) : Number.NaN;

  return new TravelServiceError(
    envelope.data.error.code,
    res.status,
    envelope.data.error.message,
    {
      retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : undefined,
      details: envelope.data.error.details,
    },
  );
}

interface CacheEntry {
  readonly etag: string;
  readonly body: string;
}

function withResilience(
  send: TravelFetch,
  timeoutMs: number,
  sleep: (ms: number) => Promise<void>,
  random: () => number,
): (request: Request) => Promise<Response> {
  return (request) => {
    const signal = AbortSignal.timeout(timeoutMs);
    const attempt = () => exchange(send, new Request(request, { signal }));

    const run = async (): Promise<Response> => {
      if (request.method !== "GET") {
        return attempt();
      }
      try {
        const res = await attempt();
        if (res.status < 500) return res;
      } catch {
        // Retry once after jittered backoff; second failure propagates.
      }
      await beforeAbort(sleep(computeJitteredRetryDelayMs(random)), signal);
      signal.throwIfAborted();
      return attempt();
    };

    return beforeAbort(run(), signal).catch((err: unknown) => {
      throw toUnavailableError(err);
    });
  };
}

function createEtagCacheTransport(
  send: (request: Request) => Promise<Response>,
  capacity: number,
  onStaleFallback: TravelServiceOptions["onStaleFallback"],
) {
  const entries = new Map<string, CacheEntry>();
  const urlByResponse = new WeakMap<object, string>();

  function store(key: string, entry: CacheEntry): void {
    if (capacity <= 0) return;
    entries.delete(key);
    entries.set(key, entry);
    for (const oldest of entries.keys()) {
      if (entries.size <= capacity) break;
      entries.delete(oldest);
    }
  }

  function buildCachedResponse(entry: CacheEntry): Response {
    return new Response(entry.body, {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  async function remember(key: string, res: Response): Promise<Response> {
    const etag = res.headers.get("ETag");
    if (res.status !== 200 || !etag) {
      entries.delete(key);
      return res;
    }
    const body = await res.text();
    store(key, { etag, body });
    const wrapped = new Response(body, {
      status: res.status,
      headers: res.headers,
    });
    urlByResponse.set(wrapped, key);
    return wrapped;
  }

  async function staleOrFail(
    key: string,
    entry: CacheEntry | undefined,
    failure: Response | TravelServiceError,
  ): Promise<Response> {
    if (!entry) {
      if (failure instanceof Response) return failure;
      throw failure;
    }
    const error =
      failure instanceof Response
        ? await toServiceError(failure)
        : failure;
    onStaleFallback?.({ key, error });
    const cached = buildCachedResponse(entry);
    urlByResponse.set(cached, key);
    return cached;
  }

  async function executeGet(request: Request): Promise<Response> {
    const key = request.url;
    const entry = entries.get(key);
    if (entry) {
      request.headers.set("If-None-Match", entry.etag);
    }

    let res: Response;
    try {
      res = await send(request);
    } catch (err) {
      return staleOrFail(key, entry, toUnavailableError(err));
    }

    if (res.status >= 500) {
      return staleOrFail(key, entry, res);
    }
    if (res.status !== 304) {
      return remember(key, res);
    }
    if (entry) {
      store(key, entry);
      const cached = buildCachedResponse(entry);
      urlByResponse.set(cached, key);
      return cached;
    }

    const unconditional = new Request(request);
    unconditional.headers.delete("If-None-Match");
    return remember(key, await send(unconditional));
  }

  return {
    executeGet,
    invalidateResponseKey(res: object): void {
      const key = urlByResponse.get(res);
      if (key !== undefined) {
        entries.delete(key);
      }
    },
    clearCache(): void {
      entries.clear();
    },
  };
}

function assertValidCategoryAndSeasonFilters(filters: {
  readonly categories?: readonly TravelCategory[];
  readonly seasons?: readonly TravelSeason[];
}): void {
  if (!CategoriesSchema.safeParse(filters.categories).success) {
    throw new TravelServiceError(
      "INVALID_CATEGORY",
      400,
      "categories must be one or more TravelCategory values.",
    );
  }
  if (!SeasonsSchema.safeParse(filters.seasons).success) {
    throw new TravelServiceError(
      "INVALID_SEASON",
      400,
      "seasons must be one or more TravelSeason values.",
    );
  }
}

/**
 * Browser-safe typed Hono RPC client for the Aparajeyo Travel API.
 * Each instance maintains its own bounded ETag LRU cache for revalidation and stale-if-error fallback.
 */
export function createTravelService(options: TravelServiceOptions = {}) {
  const baseUrl = (options.baseUrl ?? getTravelApiBaseUrl()).replace(/\/+$/, "");
  const rawFetch: TravelFetch = options.fetch ?? ((req) => fetch(req));
  const maxCacheEntries = options.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;

  const resilientSend = withResilience(rawFetch, timeoutMs, sleep, random);
  const etagTransport = createEtagCacheTransport(
    resilientSend,
    maxCacheEntries,
    options.onStaleFallback,
  );

  const client = hc<TravelApiApp>(baseUrl, {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, { ...init, cache: "no-store" });
      return request.method === "GET"
        ? etagTransport.executeGet(request)
        : resilientSend(request);
    },
  });

  async function parseValidatedResponse<T>(
    res: Pick<Response, "ok" | "status" | "json" | "headers">,
    schema: z.ZodType<T>,
  ): Promise<T> {
    if (!res.ok) {
      throw await toServiceError(res);
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      etagTransport.invalidateResponseKey(res);
      throw new TravelServiceError(
        "INTERNAL_ERROR",
        res.status,
        "Travel API returned malformed JSON.",
      );
    }
    const checked = schema.safeParse(json);
    if (!checked.success) {
      etagTransport.invalidateResponseKey(res);
      throw new TravelServiceError(
        "INTERNAL_ERROR",
        res.status,
        "Travel API response failed contract validation.",
      );
    }
    return checked.data;
  }

  return {
    /** Live GeoJSON travel pins (`GET /api/v1/pins?overlay=travel`). */
    async getTravelPins(
      filter: TravelPinsFilter = {},
    ): Promise<TravelPinsFeatureCollection> {
      assertValidCategoryAndSeasonFilters(filter);
      if (
        !PinSortSchema.safeParse(filter.sort).success ||
        !PinLimitSchema.safeParse(filter.limit).success
      ) {
        throw new TravelServiceError(
          "INVALID_QUERY",
          400,
          `sort must be one of ${TRAVEL_PIN_SORTS.join(", ")}, and limit an integer from ${PINS_LIMIT_MIN} to ${PINS_LIMIT_MAX}.`,
        );
      }

      const res = await client.api.v1.pins.$get({
        query: {
          overlay: "travel",
          district_id: filter.districtId,
          bbox: filter.bbox,
          category: filter.categories?.join(","),
          season: filter.seasons?.join(","),
          has_video: filter.hasVideo?.toString(),
          sort: filter.sort,
          limit: filter.limit?.toString(),
        },
      });
      return parseValidatedResponse(res, TravelPinsFeatureCollectionSchema);
    },

    /** Live rich travel POI detail (`GET /api/v1/pins/travel/:id`). */
    async getTravelPinDetail(id: string): Promise<TravelPinDetail> {
      const res = await client.api.v1.pins.travel[":id"].$get({
        param: { id: encodeURIComponent(id) },
      });
      return parseValidatedResponse(res, TravelPinDetailSchema);
    },

    /** Bilingual travel destination search (`GET /api/v1/travel/search`). */
    async searchTravelPlaces(
      filter: TravelSearchFilter,
    ): Promise<TravelSearchResponse> {
      assertValidCategoryAndSeasonFilters(filter);
      if (
        !SearchSortSchema.safeParse(filter.sort).success ||
        !SearchLimitSchema.safeParse(filter.limit).success
      ) {
        throw new TravelServiceError(
          "INVALID_QUERY",
          400,
          `sort must be one of ${TRAVEL_SEARCH_SORTS.join(", ")}, and limit an integer from ${SEARCH_LIMIT_MIN} to ${SEARCH_LIMIT_MAX}.`,
        );
      }

      const res = await client.api.v1.travel.search.$get({
        query: {
          q: filter.q,
          district_id: filter.districtId,
          upazila_id: filter.upazilaId,
          category: filter.categories?.join(","),
          season: filter.seasons?.join(","),
          sort: filter.sort,
          limit: filter.limit?.toString(),
        },
      });
      return parseValidatedResponse(res, TravelSearchResponseSchema);
    },

    /**
     * Fire-and-forget view beacon (`POST /api/v1/pins/travel/:id/view`).
     * Never retries and swallows all errors so UI clicks never reject.
     */
    async recordTravelPinView(id: string): Promise<void> {
      try {
        await client.api.v1.pins.travel[":id"].view.$post({
          param: { id: encodeURIComponent(id) },
        });
      } catch {
        // View beacons are non-critical telemetry.
      }
    },

    /** Clears the instance's ETag LRU cache. */
    clearCache(): void {
      etagTransport.clearCache();
    },
  };
}

export type TravelService = ReturnType<typeof createTravelService>;
