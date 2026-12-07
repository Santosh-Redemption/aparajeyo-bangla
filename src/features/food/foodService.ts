import { hc } from "hono/client";
import { z } from "zod";
import type { FoodApiApp } from "./api/app";
import {
  FOOD_CATEGORIES, FOOD_PIN_SORTS, type FOOD_ERROR_CODES, PINS_LIMIT_MAX, PINS_LIMIT_MIN,
} from "./contract/enums";
import {
  ApiErrorResponseSchema,
  FoodPinDetailSchema,
  FoodPinsFeatureCollectionSchema,
  FoodReviewsResponseSchema,
  SubmitFoodReviewResponseSchema,
} from "./contract/schemas";
import type {
  FoodCategory,
  FoodPinDetail,
  FoodPinSort,
  FoodPinsFeatureCollection,
  FoodReviewsResponse,
  SubmitFoodReviewInput,
  SubmitFoodReviewResponse,
} from "./types";

/** `globalThis.fetch` and a Hono `app.fetch` both satisfy this. */
export type FoodFetch = (request: Request) => Response | Promise<Response>;

export interface FoodServiceDeps {
  baseUrl: string;
  fetch?: FoodFetch;
  /** The most responses kept for ETag revalidation. */
  cacheCapacity?: number;
  /** The longest an exchange with the API may take before it counts as unanswered. */
  timeoutMs?: number;
  /** Told each time a cached payload answers in place of a failed request. */
  onStale?: (stale: { url: string; error: FoodApiError }) => void;
}

export interface FoodPinsFilter {
  districtId?: string;
  /** "minLng,minLat,maxLng,maxLat". Cannot be combined with districtId. */
  bbox?: string;
  categories?: FoodCategory[];
  hasVideo?: boolean;
  /** v0.4: the order of the pins. Omitted is `"default"`, the order of v0.2. */
  sort?: FoodPinSort;
  /** v0.4: at most this many pins, after sorting. A whole number from 1 to 5000. */
  limit?: number;
}

/** The API's codes, plus the client-only code for a request that got no response (contract C2). */
export type FoodClientErrorCode = (typeof FOOD_ERROR_CODES)[number] | "UPSTREAM_UNAVAILABLE";

export class FoodApiError extends Error {
  readonly status: number;
  readonly code: FoodClientErrorCode;
  /** For RATE_LIMITED: the seconds to wait before submitting again (the Retry-After header). */
  readonly retryAfterSeconds?: number;

  constructor(status: number, code: FoodClientErrorCode, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = "FoodApiError";
    this.status = status;
    this.code = code;
    if (retryAfterSeconds !== undefined) this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface FoodReviewsPage {
  /** 1-50, default 20. */
  limit?: number;
  /** Default 0. */
  offset?: number;
}

/** The saved review and the place's new aggregates; `created` is false when it replaced the guest's earlier review. */
export type SubmitFoodReviewResult = SubmitFoodReviewResponse & { created: boolean };

const CategoriesSchema = z.array(z.enum(FOOD_CATEGORIES)).min(1).optional();
const SortSchema = z.enum(FOOD_PIN_SORTS).optional();
const LimitSchema = z.number().int().min(PINS_LIMIT_MIN).max(PINS_LIMIT_MAX).optional();

/** Maps a non-2xx response. A body that is not the contract envelope (a proxy page, say) is internal. */
async function toApiError(res: Pick<Response, "status" | "json" | "headers">): Promise<FoodApiError> {
  const body = await res.json().catch(() => undefined);
  const envelope = ApiErrorResponseSchema.safeParse(body);
  if (!envelope.success) {
    return new FoodApiError(res.status, "INTERNAL_ERROR", `Food API request failed with HTTP ${res.status}.`);
  }
  const retryAfter = Number(res.headers.get("Retry-After") ?? Number.NaN);
  return new FoodApiError(
    res.status,
    envelope.data.error.code,
    envelope.data.error.message,
    Number.isFinite(retryAfter) ? retryAfter : undefined,
  );
}

/** Picks the best available bilingual display name following the contract fallback rule. */
export function getFoodDisplayName(
  place: { name_en: string | null; name_bn: string | null },
  language: "en" | "bn"
): string {
  if (language === "bn") {
    return place.name_bn ?? place.name_en ?? "";
  }
  return place.name_en ?? place.name_bn ?? "";
}

/** Settles with `work`, or rejects as soon as `signal` aborts, even when `work` ignores the signal. */
function beforeAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
  });
}

/** Statuses whose responses cannot carry a body. */
const BODILESS_STATUSES: ReadonlySet<number> = new Set([101, 103, 204, 205, 304]);

/** One exchange, body included, so that nothing is left to stall or fail afterwards. */
async function exchange(send: FoodFetch, request: Request): Promise<Response> {
  const res = await send(request);
  const body = BODILESS_STATUSES.has(res.status) ? null : await res.arrayBuffer();
  return new Response(body, { status: res.status, headers: res.headers });
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 200-400 ms, jittered so that clients do not all return at once. */
const retryDelayMs = () => 200 + Math.random() * 200;

const unavailable = (err: unknown) => {
  const reason = err instanceof Error ? err.message : String(err);
  return new FoodApiError(0, "UPSTREAM_UNAVAILABLE", `Food API request failed: ${reason}`);
};

/**
 * Retries a network error or a 5xx of a GET once. `timeoutMs` bounds both attempts together, so an
 * unanswered request fails after that long and is not sent again. Only a GET is repeated: a review
 * submission is sent once. A request that gets no response rejects with `UPSTREAM_UNAVAILABLE`, and
 * with nothing else.
 */
function withResilience(send: FoodFetch, timeoutMs: number): (request: Request) => Promise<Response> {
  return (request) => {
    const signal = AbortSignal.timeout(timeoutMs);
    const attempt = () => exchange(send, new Request(request, { signal }));
    const withRetry = async () => {
      if (request.method !== "GET") return attempt();
      try {
        const res = await attempt();
        if (res.status < 500) return res;
      } catch {
        // Nothing to keep: the second attempt's outcome is the one reported.
      }
      await sleep(retryDelayMs());
      signal.throwIfAborted();
      return attempt();
    };
    return beforeAbort(withRetry(), signal).catch((err: unknown) => {
      throw unavailable(err);
    });
  };
}

interface Entry {
  etag: string;
  body: string;
}

const answerWith = ({ body }: Entry) =>
  new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });

/**
 * Revalidates by ETag: a `304` is answered with the body stored for that URL. That body also answers
 * a request that got no response or a 5xx (stale-if-error), and `onStale` is then told why. Any other
 * answer is the API's word on that URL, so it replaces the entry: a 200 with its body, anything else
 * (a 404 for a removed place, say) with nothing.
 */
function withEtagCache(
  send: (request: Request) => Promise<Response>,
  capacity: number,
  onStale: FoodServiceDeps["onStale"],
): (request: Request) => Promise<Response> {
  const entries = new Map<string, Entry>();

  function store(url: string, entry: Entry): void {
    entries.delete(url);
    entries.set(url, entry);
    // A Map iterates in insertion order, so the first key is the oldest.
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
    return new Response(body, res);
  }

  /** Answers with `entry` in place of a failure, or reports the failure when there is none. */
  async function staleOr(url: string, entry: Entry | undefined, failure: Response | FoodApiError) {
    if (!entry) {
      if (failure instanceof Response) return failure;
      throw failure;
    }
    onStale?.({ url, error: failure instanceof Response ? await toApiError(failure) : failure });
    return answerWith(entry);
  }

  return async (request) => {
    const { url } = request;
    const entry = entries.get(url);
    if (entry) request.headers.set("If-None-Match", entry.etag);
    let res: Response;
    try {
      res = await send(request);
    } catch (err) {
      return staleOr(url, entry, err instanceof FoodApiError ? err : unavailable(err));
    }
    if (res.status >= 500) return staleOr(url, entry, res);
    if (res.status !== 304) return remember(url, res);
    if (entry) {
      store(url, entry); // marks it most recently used
      return answerWith(entry);
    }
    // Nothing here to answer it with: ask once more, unconditionally.
    const retry = new Request(request);
    retry.headers.delete("If-None-Match");
    return remember(url, await send(retry));
  };
}

/**
 * The client of the Food API. Each instance owns its cache: browser code holds one instance,
 * and nothing is shared between server requests unless the caller shares the instance.
 */
export function createFoodService({
  baseUrl,
  fetch: send = (request) => fetch(request),
  cacheCapacity = 64,
  timeoutMs = 5000,
  onStale,
}: FoodServiceDeps) {
  const resilientSend = withResilience(send, timeoutMs);
  const cachedSend = withEtagCache(resilientSend, cacheCapacity, onStale);
  const client = hc<FoodApiApp>(baseUrl, {
    // This cache does the revalidation, so the browser's HTTP cache stays out of it. A POST shares its
    // URL with the reviews list, so it bypasses the cache: its answer must never stand in for the list.
    fetch: (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, { ...init, cache: "no-store" });
      return request.method === "GET" ? cachedSend(request) : resilientSend(request);
    },
  });

  return {
    /** Live GeoJSON food pins (`GET /api/v1/pins?overlay=food`). */
    async getFoodPins(filter: FoodPinsFilter = {}): Promise<FoodPinsFeatureCollection> {
      if (!CategoriesSchema.safeParse(filter.categories).success) {
        throw new FoodApiError(400, "INVALID_CATEGORY", "categories must be one or more FoodCategory values.");
      }
      if (!SortSchema.safeParse(filter.sort).success || !LimitSchema.safeParse(filter.limit).success) {
        throw new FoodApiError(
          400,
          "INVALID_QUERY",
          `sort must be one of ${FOOD_PIN_SORTS.join(", ")}, and limit a whole number from ${PINS_LIMIT_MIN} to ${PINS_LIMIT_MAX}.`,
        );
      }
      const res = await client.api.v1.pins.$get({
        query: {
          overlay: "food",
          district_id: filter.districtId,
          bbox: filter.bbox,
          category: filter.categories?.join(","),
          has_video: filter.hasVideo?.toString(),
          sort: filter.sort,
          limit: filter.limit?.toString(),
        },
      });
      if (!res.ok) throw await toApiError(res);
      return FoodPinsFeatureCollectionSchema.parse(await res.json());
    },

    /** Live Rich Pin Card detail (`GET /api/v1/pins/food/:id`). */
    async getFoodPinDetail(id: string): Promise<FoodPinDetail> {
      // hc inserts path params verbatim.
      const res = await client.api.v1.pins.food[":id"].$get({ param: { id: encodeURIComponent(id) } });
      if (!res.ok) throw await toApiError(res);
      return FoodPinDetailSchema.parse(await res.json());
    },

    /** A page of a place's approved guest reviews, newest first (`GET /api/v1/pins/food/:id/reviews`). */
    async getFoodPinReviews(placeId: string, page: FoodReviewsPage = {}): Promise<FoodReviewsResponse> {
      const res = await client.api.v1.pins.food[":id"].reviews.$get({
        param: { id: encodeURIComponent(placeId) },
        query: { limit: page.limit?.toString(), offset: page.offset?.toString() },
      });
      if (!res.ok) throw await toApiError(res);
      return FoodReviewsResponseSchema.parse(await res.json());
    },

    /**
     * Rates a place as a guest (`POST /api/v1/pins/food/:id/reviews`). Sent once, never retried.
     * Rejects with FoodApiError: INVALID_REVIEW, REVIEW_INAPPROPRIATE_CONTENT, RATE_LIMITED (see
     * retryAfterSeconds), FOOD_PLACE_NOT_FOUND, INVALID_ID or UPSTREAM_UNAVAILABLE.
     */
    async submitFoodPinReview(placeId: string, input: SubmitFoodReviewInput): Promise<SubmitFoodReviewResult> {
      const res = await client.api.v1.pins.food[":id"].reviews.$post({
        param: { id: encodeURIComponent(placeId) },
        json: input,
      });
      if (!res.ok) throw await toApiError(res);
      return { ...SubmitFoodReviewResponseSchema.parse(await res.json()), created: res.status === 201 };
    },

    /**
     * Counts a view of a place (`POST /api/v1/pins/food/:id/view`), for the badge and the sort orders.
     * A beacon: sent once and never retried, and it never rejects, so it is safe to call without
     * `await` from a click handler. A network failure, a 429 or any other answer is ignored.
     */
    async recordFoodPinView(placeId: string): Promise<void> {
      try {
        await client.api.v1.pins.food[":id"].view.$post({ param: { id: encodeURIComponent(placeId) } });
      } catch {
        // Nothing to tell the user about a lost view.
      }
    },
  };
}

export type FoodService = ReturnType<typeof createFoodService>;
