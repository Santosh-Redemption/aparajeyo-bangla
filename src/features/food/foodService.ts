import { hc } from "hono/client";
import { z } from "zod";
import type { FoodApiApp } from "./api/app";
import {
  FOOD_CATEGORIES, FOOD_PIN_SORTS, type FOOD_ERROR_CODES, PINS_LIMIT_MAX, PINS_LIMIT_MIN,
} from "./contract/enums";
import {
  ApiErrorResponseSchema,
  CommunityApiErrorResponseSchema,
  CommunityPostDetailSchema,
  CommunityPostsResponseSchema,
  CommunityPostResponseSchema,
  CommunityRepliesResponseSchema,
  CommunityReplyResponseSchema,
  CommunityVoteResponseSchema,
  ConfirmDishPriceResponseSchema,
  DishPriceApiErrorResponseSchema,
  DishPriceResponseSchema,
  FoodPinDetailSchema,
  FoodPinsFeatureCollectionSchema,
  FoodPlaceMenuResponseSchema,
  FoodReviewsResponseSchema,
  FoodSearchResponseSchema,
  OwnDishPricesResponseSchema,
  SubmitFoodReviewResponseSchema,
} from "./contract/schemas";
import type {
  CommunityErrorCode,
  CommunityPostDetail,
  CommunityPostsQueryParams,
  CommunityPostsResponse,
  CommunityPostResponse,
  CommunityRepliesResponse,
  CommunityReplyResponse,
  CommunityVoteResponse,
  ConfirmDishPriceResponse,
  CreateCommunityPostInput,
  CreateCommunityReplyInput,
  CreateDishPriceInput,
  DishPriceErrorCode,
  DishPriceResponse,
  FoodCategory,
  FoodPinDetail,
  FoodPinSort,
  FoodPinsFeatureCollection,
  FoodPlaceMenuResponse,
  FoodReviewsResponse,
  FoodSearchQueryParams,
  FoodSearchResponse,
  OwnDishPricesResponse,
  ReportCommunityItemInput,
  ReportDishPriceInput,
  SubmitFoodReviewInput,
  SubmitFoodReviewResponse,
  UpdateCommunityPostInput,
  UpdateCommunityReplyInput,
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

/** A failure of a community method. Its codes are apart from FoodApiError's, whose union stays closed (contract v0.7). */
export class FoodCommunityApiError extends Error {
  readonly status: number;
  readonly code: CommunityErrorCode | FoodClientErrorCode;
  /** For RATE_LIMITED: the seconds to wait before trying again (the Retry-After header). */
  readonly retryAfterSeconds?: number;

  constructor(status: number, code: CommunityErrorCode | FoodClientErrorCode, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = "FoodCommunityApiError";
    this.status = status;
    this.code = code;
    if (retryAfterSeconds !== undefined) this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** v0.9: every code a dish-price method can fail with. */
export type DishPriceClientErrorCode =
  | DishPriceErrorCode
  | Extract<CommunityErrorCode, "AUTHOR_TOKEN_REQUIRED" | "AUTHOR_BANNED" | "NOT_ITEM_AUTHOR" | "OWN_ITEM_NOT_ALLOWED">
  | FoodClientErrorCode;

/** v0.9: a failure of a dish-price method. */
export class FoodDishPriceApiError extends Error {
  readonly status: number;
  readonly code: DishPriceClientErrorCode;
  /** For RATE_LIMITED: the seconds to wait before trying again (the Retry-After header). */
  readonly retryAfterSeconds?: number;

  constructor(status: number, code: DishPriceClientErrorCode, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = "FoodDishPriceApiError";
    this.status = status;
    this.code = code;
    if (retryAfterSeconds !== undefined) this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** A page of a thread's replies. `cursor` is the previous page's next_cursor; `limit` is 1-50, default 20. */
export interface CommunityRepliesPage {
  cursor?: string;
  limit?: number;
}

export interface FoodReviewsPage {
  /** 1-50, default 20. */
  limit?: number;
  /** Default 0. */
  offset?: number;
}

/** v0.9: what getFoodPlaceMenu reads besides the official menus. */
export interface FoodPlaceMenuOptions {
  includeCommunity?: boolean;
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

/** As toApiError, with the codes of the community. */
async function toCommunityError(res: Pick<Response, "status" | "json" | "headers">): Promise<FoodCommunityApiError> {
  const envelope = CommunityApiErrorResponseSchema.safeParse(await res.json().catch(() => undefined));
  if (!envelope.success) {
    return new FoodCommunityApiError(res.status, "INTERNAL_ERROR", `Food API request failed with HTTP ${res.status}.`);
  }
  const { code, message } = envelope.data.error;
  const retryAfter = Number(res.headers.get("Retry-After") ?? Number.NaN);
  return new FoodCommunityApiError(res.status, code, message, Number.isFinite(retryAfter) ? retryAfter : undefined);
}

/** As toApiError, with the codes of the dish prices. */
async function toDishPriceError(res: Pick<Response, "status" | "json" | "headers">): Promise<FoodDishPriceApiError> {
  const envelope = DishPriceApiErrorResponseSchema.safeParse(await res.json().catch(() => undefined));
  if (!envelope.success) {
    return new FoodDishPriceApiError(res.status, "INTERNAL_ERROR", `Food API request failed with HTTP ${res.status}.`);
  }
  const { code, message } = envelope.data.error;
  const retryAfter = Number(res.headers.get("Retry-After") ?? Number.NaN);
  return new FoodDishPriceApiError(res.status, code, message, Number.isFinite(retryAfter) ? retryAfter : undefined);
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

/** v0.9: a GET that may hold community prices, so its answer must never come from this cache after a failure. */
const isCommunityRead = (url: string) => {
  const query = new URL(url).searchParams;
  return query.get("include") === "community" || query.has("include_community");
};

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
 * Revalidates by ETag: a `304` is answered with the body stored for that URL and reader (X-Author-Token).
 * With `onStale`, that body also answers a request that got no response or a 5xx (stale-if-error), and
 * `onStale` is then told why; without it, such a failure is always reported. Any other
 * answer is the API's word on that URL, so it replaces the entry: a 200 with its body, anything else
 * (a 404 for a removed place, say) with nothing.
 */
function withEtagCache(
  send: (request: Request) => Promise<Response>,
  capacity: number,
  onStale?: FoodServiceDeps["onStale"],
): (request: Request) => Promise<Response> {
  const entries = new Map<string, Entry>();

  function store(key: string, entry: Entry): void {
    entries.delete(key);
    entries.set(key, entry);
    // A Map iterates in insertion order, so the first key is the oldest.
    for (const oldest of entries.keys()) {
      if (entries.size <= capacity) break;
      entries.delete(oldest);
    }
  }

  async function remember(key: string, res: Response): Promise<Response> {
    const etag = res.headers.get("ETag");
    if (res.status !== 200 || !etag) {
      entries.delete(key);
      return res;
    }
    const body = await res.text();
    store(key, { etag, body });
    return new Response(body, res);
  }

  /** Answers with `entry` in place of a failure, or reports the failure when there is none. */
  async function staleOr(url: string, entry: Entry | undefined, failure: Response | FoodApiError) {
    if (!entry || !onStale) {
      if (failure instanceof Response) return failure;
      throw failure;
    }
    onStale({ url, error: failure instanceof Response ? await toApiError(failure) : failure });
    return answerWith(entry);
  }

  return async (request) => {
    const { url } = request;
    // The API answers each author differently, so one reader's body is never another's.
    const key = `${request.headers.get("X-Author-Token") ?? ""} ${url}`;
    const entry = entries.get(key);
    if (entry) request.headers.set("If-None-Match", entry.etag);
    let res: Response;
    try {
      res = await send(request);
    } catch (err) {
      return staleOr(url, entry, err instanceof FoodApiError ? err : unavailable(err));
    }
    if (res.status >= 500) return staleOr(url, entry, res);
    if (res.status !== 304) return remember(key, res);
    if (entry) {
      store(key, entry); // marks it most recently used
      return answerWith(entry);
    }
    // Nothing here to answer it with: ask once more, unconditionally.
    const retry = new Request(request);
    retry.headers.delete("If-None-Match");
    return remember(key, await send(retry));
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
  const cachedSend = withEtagCache(resilientSend, cacheCapacity, (stale) => onStale?.(stale));
  // Without stale-if-error: a community that was switched off must not live on in this cache (ADR-F14). The same
  // for community dish prices (v0.9).
  const communitySend = withEtagCache(resilientSend, cacheCapacity);
  const client = hc<FoodApiApp>(baseUrl, {
    // This cache does the revalidation, so the browser's HTTP cache stays out of it. A POST shares its
    // URL with the reviews list, so it bypasses the cache: its answer must never stand in for the list.
    fetch: (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, { ...init, cache: "no-store" });
      if (request.method !== "GET") return resilientSend(request);
      return isCommunityRead(request.url) ? communitySend(request) : cachedSend(request);
    },
  });

  /**
   * The district community (contract v0.7 §2.7) as one reader, `authorToken`: the guest's per-device review token,
   * or nothing, with which every write is AUTHOR_TOKEN_REQUIRED. Failures are FoodCommunityApiError. A write is
   * sent once and never retried: "try again" is another call with the same client_id.
   */
  function community(authorToken?: string) {
    const { posts, replies } = hc<FoodApiApp>(baseUrl, {
      headers: authorToken === undefined ? {} : { "X-Author-Token": authorToken },
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        try {
          const request = new Request(input, { ...init, cache: "no-store" });
          return await (request.method === "GET" ? communitySend(request) : resilientSend(request));
        } catch (err) {
          const { status, code, message } = err instanceof FoodApiError ? err : unavailable(err);
          throw new FoodCommunityApiError(status, code, message);
        }
      },
    }).api.v1.food.community;

    return {
      /** A page of a district's posts. With mode "off" it is empty. */
      async listPosts({ limit, ...query }: CommunityPostsQueryParams): Promise<CommunityPostsResponse> {
        const res = await posts.$get({ query: { ...query, limit: limit?.toString() } });
        if (!res.ok) throw await toCommunityError(res);
        return CommunityPostsResponseSchema.parse(await res.json());
      },

      /** A post with the first page of its replies. */
      async getPost(id: string): Promise<CommunityPostDetail> {
        const res = await posts[":id"].$get({ param: { id: encodeURIComponent(id) } });
        if (!res.ok) throw await toCommunityError(res);
        return CommunityPostDetailSchema.parse(await res.json());
      },

      /** A page of a post's replies, oldest first. */
      async listReplies(postId: string, { cursor, limit }: CommunityRepliesPage = {}): Promise<CommunityRepliesResponse> {
        const res = await posts[":id"].replies.$get({
          param: { id: encodeURIComponent(postId) },
          query: { cursor, limit: limit?.toString() },
        });
        if (!res.ok) throw await toCommunityError(res);
        return CommunityRepliesResponseSchema.parse(await res.json());
      },

      /** Publishes a post, or returns the one that this client_id already made. Its `state` may be "pending". */
      async createPost(input: CreateCommunityPostInput): Promise<CommunityPostResponse> {
        const res = await posts.$post({ json: input });
        if (!res.ok) throw await toCommunityError(res);
        return CommunityPostResponseSchema.parse(await res.json());
      },

      /** Edits an own post within 15 minutes, or resolves and reopens it (`is_resolved`) at any time. */
      async updatePost(id: string, input: UpdateCommunityPostInput): Promise<CommunityPostResponse> {
        const res = await posts[":id"].$patch({ param: { id: encodeURIComponent(id) }, json: input });
        if (!res.ok) throw await toCommunityError(res);
        return CommunityPostResponseSchema.parse(await res.json());
      },

      /** Erases an own post for good, in every launch mode. */
      async deletePost(id: string): Promise<void> {
        const res = await posts[":id"].$delete({ param: { id: encodeURIComponent(id) } });
        if (!res.ok) throw await toCommunityError(res);
      },

      /** Answers a post. As createPost for a repeated client_id. */
      async createReply(postId: string, input: CreateCommunityReplyInput): Promise<CommunityReplyResponse> {
        const res = await posts[":id"].replies.$post({ param: { id: encodeURIComponent(postId) }, json: input });
        if (!res.ok) throw await toCommunityError(res);
        return CommunityReplyResponseSchema.parse(await res.json());
      },

      /** Edits an own reply within 15 minutes. */
      async updateReply(id: string, input: UpdateCommunityReplyInput): Promise<CommunityReplyResponse> {
        const res = await replies[":id"].$patch({ param: { id: encodeURIComponent(id) }, json: input });
        if (!res.ok) throw await toCommunityError(res);
        return CommunityReplyResponseSchema.parse(await res.json());
      },

      /** Erases an own reply for good, in every launch mode. */
      async deleteReply(id: string): Promise<void> {
        const res = await replies[":id"].$delete({ param: { id: encodeURIComponent(id) } });
        if (!res.ok) throw await toCommunityError(res);
      },

      /** Adds or removes the reader's upvote. Saying the same twice changes nothing. */
      async setVote(kind: "post" | "reply", id: string, isVoted: boolean): Promise<CommunityVoteResponse> {
        const { vote } = (kind === "post" ? posts : replies)[":id"];
        const param = { id: encodeURIComponent(id) };
        const res = await (isVoted ? vote.$put({ param }) : vote.$delete({ param }));
        if (!res.ok) throw await toCommunityError(res);
        return CommunityVoteResponseSchema.parse(await res.json());
      },

      /** Reports someone else's post or reply. A repeat replaces the earlier reason. */
      async report(kind: "post" | "reply", id: string, input: ReportCommunityItemInput): Promise<void> {
        const { report } = (kind === "post" ? posts : replies)[":id"];
        const res = await report.$post({ param: { id: encodeURIComponent(id) }, json: input });
        if (!res.ok) throw await toCommunityError(res);
      },
    };
  }

  /**
   * v0.9 (contract §2.9): guest dish prices, as one author, `authorToken`: the guest's per-device review token.
   * Failures are FoodDishPriceApiError. A write is sent once and never retried: "try again" is another call with
   * the same client_id.
   */
  function dishPrices(authorToken?: string) {
    const { v1 } = hc<FoodApiApp>(baseUrl, {
      headers: authorToken === undefined ? {} : { "X-Author-Token": authorToken },
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        try {
          const request = new Request(input, { ...init, cache: "no-store" });
          // The only GET here is `mine`, which must not outlive a failure either.
          return await (request.method === "GET" ? communitySend(request) : resilientSend(request));
        } catch (err) {
          const { status, code, message } = err instanceof FoodApiError ? err : unavailable(err);
          throw new FoodDishPriceApiError(status, code, message);
        }
      },
    }).api;
    const own = v1.food["dish-prices"];

    return {
      /** The author's own prices at a place, whatever their state. With mode "off" it is empty. */
      async mine(placeId: string): Promise<OwnDishPricesResponse> {
        const res = await own.mine.$get({ query: { place_id: placeId } });
        if (!res.ok) throw await toDishPriceError(res);
        return OwnDishPricesResponseSchema.parse(await res.json());
      },

      /** Reports a price, or returns the one that this client_id already made. Its `state` may be "pending". */
      async create(placeId: string, input: CreateDishPriceInput): Promise<DishPriceResponse> {
        const res = await v1.pins.food[":id"]["dish-prices"].$post({ param: { id: encodeURIComponent(placeId) }, json: input });
        if (!res.ok) throw await toDishPriceError(res);
        return DishPriceResponseSchema.parse(await res.json());
      },

      /** Erases an own price for good, in every launch mode. */
      async remove(id: string): Promise<void> {
        const res = await own[":id"].$delete({ param: { id: encodeURIComponent(id) } });
        if (!res.ok) throw await toDishPriceError(res);
      },

      /** "Still accurate", for someone else's price. `counted` says whether it refreshed the price. */
      async confirm(id: string): Promise<ConfirmDishPriceResponse> {
        const res = await own[":id"].confirmation.$put({ param: { id: encodeURIComponent(id) } });
        if (!res.ok) throw await toDishPriceError(res);
        return ConfirmDishPriceResponseSchema.parse(await res.json());
      },

      /** Reports someone else's price. A repeat replaces the earlier reason. */
      async report(id: string, input: ReportDishPriceInput): Promise<void> {
        const res = await own[":id"].reports.$post({ param: { id: encodeURIComponent(id) }, json: input });
        if (!res.ok) throw await toDishPriceError(res);
      },
    };
  }

  return {
    community,
    dishPrices,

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

    /**
     * Searches places by name and filters (`GET /api/v1/food/search`). Needs at least one filter. Show the
     * answer's attribution_text with the results.
     */
    async searchFoodPlaces({ limit, max_price_bdt, ...query }: FoodSearchQueryParams): Promise<FoodSearchResponse> {
      const res = await client.api.v1.food.search.$get({
        query: { ...query, limit: limit?.toString(), max_price_bdt: max_price_bdt?.toString() },
      });
      if (!res.ok) throw await toApiError(res);
      return FoodSearchResponseSchema.parse(await res.json());
    },

    /** Live Rich Pin Card detail (`GET /api/v1/pins/food/:id`). */
    async getFoodPinDetail(id: string): Promise<FoodPinDetail> {
      // hc inserts path params verbatim.
      const res = await client.api.v1.pins.food[":id"].$get({ param: { id: encodeURIComponent(id) } });
      if (!res.ok) throw await toApiError(res);
      return FoodPinDetailSchema.parse(await res.json());
    },

    /**
     * v0.8: a place's menus from approved first-party sites (`GET /api/v1/pins/food/:id/menu`), outlet menus
     * first; `menus: []` when it has none. Show each menu's attribution wherever a price is shown.
     * v0.9: `includeCommunity` adds `community`, the prices that guests reported. That read is never answered
     * from an old body after a failure.
     */
    async getFoodPlaceMenu(id: string, { includeCommunity = false }: FoodPlaceMenuOptions = {}): Promise<FoodPlaceMenuResponse> {
      const res = await client.api.v1.pins.food[":id"].menu.$get({
        param: { id: encodeURIComponent(id) },
        query: includeCommunity ? { include: "community" } : {},
      });
      if (!res.ok) throw await toApiError(res);
      return FoodPlaceMenuResponseSchema.parse(await res.json());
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
