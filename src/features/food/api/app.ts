import { type Context, Hono, type TypedResponse } from "hono";
import { cors } from "hono/cors";
import { etag, RETAINED_304_HEADERS } from "hono/etag";
import type { JSONParsed } from "hono/utils/types";
import {
  FoodPinDetailSchema, FoodPinsFeatureCollectionSchema, FoodPlaceMenuResponseSchema, FoodReviewsResponseSchema,
  FoodSearchResponseSchema,
} from "../contract/schemas";
import { MENU_SERVED_DAYS } from "../contract/enums";
import type { SubmitFoodReviewResponse } from "../types";
import { licensesWith } from "./attribution";
import { systemClock, type Clock } from "./clock";
import { createCommunityRoutes } from "./community";
import { createItemModerator, type ItemModerator } from "./community_moderation";
import { createCommunityRepository, type CommunityRepository } from "./community_repository";
import type { Config } from "./config";
import { cuisineNamedBy } from "./cuisine_synonyms";
import { createPgPool } from "./db";
import { createDishPriceModerator, type DishPriceModerator } from "./dish_price_moderation";
import { createDishPriceRepository, servedSinceAt, type DishPriceRepository } from "./dish_price_repository";
import { createDishPriceRoutes } from "./dish_prices";
import { errorBody } from "./errors";
import { healthHandler } from "./health";
import { createImgproxySigner, type ImgproxySigner } from "./imgproxy";
import { consoleLogger, type Logger } from "./logger";
import {
  toCollection, toCommunityMenu, toFoodReview, toPinDetail, toPlaceMenu, toReviewsResponse, toReviewStats,
  toSearchResponse,
} from "./mappers";
import type { Metrics } from "./metrics";
import { createReviewModerator, createVerdictCache, judgesFromConfig, type ReviewModerator } from "./moderation";
import { observeRequests } from "./observe";
import { createRateLimiter, type RateLimiter, type RateRule } from "./ratelimit";
import { createFoodRepository, type FoodRepository, type PinScope } from "./repository";
import { rateLimited, requestIp } from "./request";
import { reviewerHash } from "./reviewer";
import { createTelemetry } from "./telemetry";
import { snapToZ12TileRange } from "./tiles";
import {
  detailParamValidator, makePinsQuerySchema, makeSearchQuerySchema, menuQueryValidator, pinsQueryValidator,
  reviewBodyValidator, reviewJsonGuard, reviewsQueryValidator, searchQueryValidator,
} from "./validation";
import {
  type CommunityKey, createValkeyCache, detailKey, filterHash, menuKey, pinsKey, reviewsKey, searchKey, type StoredJson,
  type ValkeyCache,
} from "./valkey";

const CORS_304_HEADERS = ["access-control-allow-origin", "access-control-expose-headers"];
const PINS_TTL_SECONDS = 3600;
// An hour, like the pins: a view never bumps food:epoch, so view_count reaches a cached detail only when
// it expires. A longer life would let a pin badge and its detail card disagree for a day.
const DETAIL_TTL_SECONDS = 3600;
const REVIEWS_TTL_SECONDS = 3600;
// Like the pins: views reach a cached search when it expires; imports, edits and reviews bump food:epoch.
const SEARCH_TTL_SECONDS = 3600;
// Like the detail, so a detail's has_menu and the menu route agree within the hour after day 60.
const MENU_TTL_SECONDS = 3600;
// v0.9 (spec §9.4): a response that may hold community prices is short-lived, because a moderator's
// decision in Studio cannot reach Valkey.
const COMMUNITY_TTL_SECONDS = 300;
const DAY_MS = 86_400_000;

/**
 * v0.8 (spec §9.1): menus confirmed since this instant are served. From the injected clock, never SQL
 * now(), so tests and the cache see one cutoff.
 */
const menusServedSince = (clock: Clock) => new Date(clock.now() - MENU_SERVED_DAYS * DAY_MS);

interface FoodAppDeps {
  config: Pick<Config, "districtIds" | "upazilaDistricts" | "corsAllowedOrigins" | "reviews" | "search" | "community" | "communityMenus">;
  repo: FoodRepository;
  community: CommunityRepository;
  dishPrices: DishPriceRepository;
  /** Decides what has ended by now, such as the 15 minutes of an edit. */
  clock: Clock;
  cache: ValkeyCache;
  rateLimiter: RateLimiter;
  signer: ImgproxySigner;
  logger: Logger;
  metrics: Metrics;
  /** Built once at startup (moderation.ts): Layer 1 rules, plus the Judges when AI keys are set. */
  moderator: ReviewModerator;
  /** The same for posts and replies of the community. */
  itemModerator: ItemModerator;
  /** The same for the name and the option of a community dish price. */
  dishModerator: DishPriceModerator;
}

/** The author name of a review whose guest gave none. */
const ANONYMOUS = "Anonymous";
// Burst limits on review submissions. Per IP allows a shared office or campus network; per token
// stops one device that rotates IPs.
const REVIEWS_PER_IP = { limit: 10, windowSeconds: 600 };
const REVIEWS_PER_TOKEN = { limit: 5, windowSeconds: 600 };
/** Generous, because many phones share one carrier-grade NAT address. */
const VIEWS_PER_IP = { limit: 120, windowSeconds: 600 };
/** A visitor counts once per place and hour (contract v0.4). */
const VIEW_PER_VISITOR_AND_PLACE = { limit: 1, windowSeconds: 3600 };

/**
 * R12: after a committed write, bump the epoch so cached responses that include it expire. A failed
 * bump is logged, not thrown: the write is committed, and the responses that read it stay correct
 * because Valkey errors already bypass the cache.
 */
async function publishChange(deps: FoodAppDeps, reason: string): Promise<void> {
  try {
    await deps.cache.bumpEpoch(reason);
  } catch {
    deps.logger.error({ reason }, "epoch bump failed after a committed write; cached responses may lag");
  }
}

/**
 * Sends a cached JSON body as it is stored: the bytes and headers of `c.json(value, 200)`, without
 * serializing it again, and typed like it, so that hc clients see the same response type. The ETag is
 * set here, so hono/etag does not hash the body again.
 */
function sendStored<T>(c: Context, entry: StoredJson<T>) {
  c.header("ETag", entry.etag);
  c.header("Content-Type", "application/json");
  // A view of the stored bytes, not a copy. A Node Buffer never sits on a SharedArrayBuffer.
  const { buffer, byteOffset, byteLength } = entry.body;
  const body = new Uint8Array(buffer as ArrayBuffer, byteOffset, byteLength);
  return c.body(body, 200) as unknown as Response & TypedResponse<JSONParsed<T>, 200, "json">;
}

function toScope(q: { district_id?: string; bbox?: [number, number, number, number] }): PinScope {
  if (q.district_id !== undefined) return { kind: "district", id: q.district_id };
  if (q.bbox !== undefined) return { kind: "bbox", tiles: snapToZ12TileRange(q.bbox) };
  return { kind: "featured" };
}

/**
 * v0.9: the parts of the key of a response that may hold community prices, or null when food:cmenu:epoch
 * cannot be read: such a response is then not cached.
 */
async function communityKey(deps: FoodAppDeps): Promise<CommunityKey | null> {
  const epoch = await deps.cache.communityMenuEpoch();
  return epoch === null ? null : { epoch, mode: deps.config.communityMenus.mode };
}

export function createFoodApp(deps: FoodAppDeps) {
  const pinsQuery = makePinsQuerySchema(deps.config.districtIds);
  const searchQuery = makeSearchQuerySchema(deps.config.districtIds, deps.config.upazilaDistricts);

  // loadConfig rejects "*" in production, so the wildcard form exists only in development and tests.
  const { corsAllowedOrigins } = deps.config;

  const routes = new Hono()
    // First, so that the time it takes includes the other middleware.
    .use("/api/v1/*", observeRequests(deps.metrics))
    .use(
      "/api/v1/*",
      cors({
        origin: corsAllowedOrigins.includes("*") ? "*" : corsAllowedOrigins,
        // POST and Content-Type: guest reviews (contract v0.3). The rest: the community (contract v0.7).
        allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allowHeaders: ["If-None-Match", "Content-Type", "X-Author-Token"],
        // Retry-After is not CORS-safelisted: without this, browser code cannot read a 429's wait.
        exposeHeaders: ["ETag", "Retry-After"],
        maxAge: 600,
      }),
    )
    // A client that sends If-None-Match itself sees the 304, so it must still pass the CORS check.
    .use("/api/v1/*", etag({ weak: true, retainedHeaders: [...RETAINED_304_HEADERS, ...CORS_304_HEADERS] }))
    .get("/api/v1/pins", pinsQueryValidator(pinsQuery), async (c) => {
      const q = c.req.valid("query");
      const scope = toScope(q);
      const epoch = await deps.cache.epoch();
      const datasetVersion = await deps.repo.getDatasetVersion(epoch);
      if (datasetVersion === null) {
        deps.logger.error({ request_id: c.req.header("x-request-id") }, "no successful food_poi_import in sync_runs");
        return c.json(errorBody("INTERNAL_ERROR"), 500);
      }
      const produce = async () =>
        toCollection(await deps.repo.findPins(scope, q), {
          scope, datasetVersion, signer: deps.signer, limit: q.limit,
        });
      const { entry, hit } = await deps.cache.cached(
        pinsKey({ datasetVersion, epoch, scope, filterHash: filterHash(q) }),
        PINS_TTL_SECONDS,
        FoodPinsFeatureCollectionSchema,
        produce,
      );
      deps.metrics.cacheResult("pins", hit);
      c.header("Cache-Control", "public, max-age=60");
      c.header("Vary", "Origin");
      c.header("X-Cache", hit ? "HIT" : "MISS");
      return sendStored(c, entry);
    })
    .get("/api/v1/pins/food/:id", detailParamValidator, async (c) => {
      const { id } = c.req.valid("param");
      const epoch = await deps.cache.epoch();
      const { entry, hit } = await deps.cache.cached(
        detailKey(epoch, id),
        DETAIL_TTL_SECONDS,
        FoodPinDetailSchema,
        async () => {
          // A merged ID answers for its survivor (contract §11 M2); a hidden or inactive survivor is not found.
          const survivor = await deps.repo.findSurvivor(id);
          const found = await deps.repo.findDetail(survivor ?? id, menusServedSince(deps.clock));
          if (found === null) return null;
          const detail = toPinDetail(found.place, found.photos, found.videos, deps.signer);
          return survivor === null ? detail : { ...detail, merged_from: id };
        },
      );
      deps.metrics.cacheResult("detail", hit);
      if (entry === null) return c.json(errorBody("FOOD_PLACE_NOT_FOUND"), 404);
      c.header("Cache-Control", "public, max-age=300");
      c.header("Vary", "Origin");
      c.header("X-Cache", hit ? "HIT" : "MISS");
      return sendStored(c, entry);
    })
    // v0.8 (spec §9.1, ADR-F15): a place's menus, from approved first-party sites.
    .get("/api/v1/pins/food/:id/menu", detailParamValidator, menuQueryValidator, async (c) => {
      const { id } = c.req.valid("param");
      // v0.9 (spec §7.1): include=community adds the community part. Without it, all of this is v0.8's.
      const isWithCommunity = c.req.valid("query")?.include !== undefined;
      const { mode } = deps.config.communityMenus;
      const epoch = await deps.cache.epoch();
      const community = isWithCommunity ? await communityKey(deps) : null;
      const { entry, hit } = await deps.cache.cached(
        !isWithCommunity ? menuKey(epoch, id) : community === null ? null : menuKey(epoch, id, community),
        isWithCommunity ? COMMUNITY_TTL_SECONDS : MENU_TTL_SECONDS,
        FoodPlaceMenuResponseSchema,
        async () => {
          // Like the detail: a merged ID answers for its survivor (contract §11 M2).
          const survivor = await deps.repo.findSurvivor(id);
          const placeId = survivor ?? id;
          const rows = await deps.repo.findMenu(placeId, menusServedSince(deps.clock));
          if (rows === null) return null;
          const menu = toPlaceMenu(placeId, rows, survivor === null ? undefined : id);
          if (!isWithCommunity) return menu;
          const hasOfficialMenu = menu.menus.length > 0;
          const prices = mode === "off" || hasOfficialMenu
            ? [] : await deps.repo.findCommunityMenu(placeId, servedSinceAt(deps.clock));
          return { ...menu, community: toCommunityMenu(prices, { mode, hasOfficialMenu }) };
        },
      );
      deps.metrics.cacheResult("menu", hit);
      if (entry === null) return c.json(errorBody("FOOD_PLACE_NOT_FOUND"), 404);
      c.header("Cache-Control", isWithCommunity ? "public, max-age=60" : "public, max-age=300");
      c.header("Vary", "Origin");
      c.header("X-Cache", hit ? "HIT" : "MISS");
      return sendStored(c, entry);
    })
    .get("/api/v1/pins/food/:id/reviews", detailParamValidator, reviewsQueryValidator, async (c) => {
      const { id } = c.req.valid("param");
      const page = c.req.valid("query");
      const epoch = await deps.cache.epoch();
      const { entry, hit } = await deps.cache.cached(
        reviewsKey(epoch, id, page),
        REVIEWS_TTL_SECONDS,
        FoodReviewsResponseSchema,
        async () => {
          const survivor = await deps.repo.findSurvivor(id);
          const placeId = survivor ?? id;
          const found = await deps.repo.findReviews(placeId, page);
          if (found === null) return null;
          const body = toReviewsResponse(placeId, found.stats, found.reviews);
          return survivor === null ? body : { ...body, merged_from: id };
        },
      );
      deps.metrics.cacheResult("reviews", hit);
      if (entry === null) return c.json(errorBody("FOOD_PLACE_NOT_FOUND"), 404);
      c.header("Cache-Control", "public, max-age=30");
      c.header("Vary", "Origin");
      c.header("X-Cache", hit ? "HIT" : "MISS");
      return sendStored(c, entry);
    })
    .post("/api/v1/pins/food/:id/reviews", detailParamValidator, reviewJsonGuard, reviewBodyValidator, async (c) => {
      const { id } = c.req.valid("param");
      const input = c.req.valid("json");
      const { reviews } = deps.config;
      const ip = requestIp(c, reviews.clientIpHeader);
      const hash = reviewerHash(reviews.hashSecretHex, { token: input.reviewer_token, ip });
      const rules: RateRule[] = [{ key: `ip:${reviewerHash(reviews.hashSecretHex, { ip })}`, ...REVIEWS_PER_IP }];
      if (input.reviewer_token !== undefined) rules.push({ key: `token:${hash}`, ...REVIEWS_PER_TOKEN });
      const decision = await deps.rateLimiter.hit(rules);
      if (!decision.allowed) return rateLimited(c, decision.retryAfterSeconds);
      const comment = input.comment || null;
      // Before any write. The rejected text is neither stored nor logged, and the guest never learns
      // why: the Judge's reason stays in the audit columns of the reviews that are kept.
      const moderation = await deps.moderator.moderateReview({ authorName: input.author_name || null, comment });
      if (moderation.action === "block") return c.json(errorBody("REVIEW_INAPPROPRIATE_CONTENT"), 400);
      // A review of a merged ID is stored on its survivor (contract §11 M2).
      const survivor = await deps.repo.findSurvivor(id);
      const placeId = survivor ?? id;
      const saved = await deps.repo.upsertReview({
        placeId,
        reviewerHash: hash,
        authorName: input.author_name || ANONYMOUS,
        rating: input.rating,
        comment,
        status: moderation.action === "review" ? "pending" : "approved",
        moderation: moderation.audit,
      });
      if (saved === null) return c.json(errorBody("FOOD_PLACE_NOT_FOUND"), 404);
      // Also for a pending review: it may be an edit that takes an approved review out of the list.
      await publishChange(deps, "review_submitted");
      const stats = toReviewStats(await deps.repo.findReviewStats(placeId));
      const body: SubmitFoodReviewResponse = {
        review: toFoodReview(saved),
        ...stats,
        status: saved.status,
        ...(survivor === null ? {} : { merged_from: id }),
      };
      return c.json(body, saved.inserted ? 201 : 200);
    })
    // A fire-and-forget beacon (contract v0.4). It must not bump food:epoch: cached responses show the new
    // count when they expire.
    .post("/api/v1/pins/food/:id/view", detailParamValidator, async (c) => {
      const { id } = c.req.valid("param");
      const { reviews } = deps.config;
      const ip = requestIp(c, reviews.clientIpHeader);
      const visitor = reviewerHash(reviews.hashSecretHex, { ip });
      // The IP budget comes first: repeats are deduped below, but they still use it up.
      const budget = await deps.rateLimiter.hit([{ key: `view-ip:${visitor}`, ...VIEWS_PER_IP }]);
      if (!budget.allowed) return rateLimited(c, budget.retryAfterSeconds);
      // A merged ID counts on its survivor, so it is resolved before the dedupe key (contract §11 M3).
      const placeId = (await deps.repo.findSurvivor(id)) ?? id;
      // One view per visitor, place and hour. A repeat is answered like a counted view: the client cannot tell.
      const first = await deps.rateLimiter.hit([
        { namespace: "view", key: `${placeId}:${visitor}`, ...VIEW_PER_VISITOR_AND_PLACE },
      ]);
      if (first.allowed) await deps.repo.recordView(placeId);
      return c.body(null, 204);
    })
    // The license of every source (contract v0.6 §11 M8), with the NOTICE of the Foursquare release the
    // latest import read (B-4). It changes only with a deploy or a new Foursquare release.
    .get("/api/v1/food/licenses", async (c) => {
      const notice = await deps.repo.findFoursquareNotice();
      c.header("Cache-Control", "public, max-age=86400");
      c.header("Vary", "Origin");
      return c.json(licensesWith(notice), 200);
    })
    // Place search (contract v0.5).
    .get("/api/v1/food/search", searchQueryValidator(searchQuery), async (c) => {
      const query = c.req.valid("query");
      const epoch = await deps.cache.epoch();
      const datasetVersion = await deps.repo.getDatasetVersion(epoch);
      if (datasetVersion === null) {
        deps.logger.error({ request_id: c.req.header("x-request-id") }, "no successful food_poi_import in sync_runs");
        return c.json(errorBody("INTERNAL_ERROR"), 500);
      }
      // v0.9 (spec §9.3, §9.4): with include_community the key and the TTL are those of community content.
      const isOptIn = query.include_community === true;
      const community = isOptIn ? await communityKey(deps) : null;
      const produce = async () => {
        const since = servedSinceAt(deps.clock);
        const rows = await deps.repo.findSearch(query, {
          wordSimilarity: deps.config.search.wordSimilarity,
          namedCuisine: query.q === null ? null : cuisineNamedBy(query.q),
          servedSince: since.menus,
          ...(isOptIn && deps.config.communityMenus.mode !== "off" ? { communitySince: since.prices } : {}),
        });
        return toSearchResponse(rows, { query, datasetVersion, signer: deps.signer });
      };
      const { entry, hit } = await deps.cache.cached(
        !isOptIn ? searchKey({ datasetVersion, epoch, query })
          : community === null ? null : searchKey({ datasetVersion, epoch, query, community }),
        isOptIn ? COMMUNITY_TTL_SECONDS : SEARCH_TTL_SECONDS,
        FoodSearchResponseSchema,
        produce,
      );
      deps.metrics.cacheResult("search", hit);
      c.header("Cache-Control", "public, max-age=60");
      c.header("Vary", "Origin");
      c.header("X-Cache", hit ? "HIT" : "MISS");
      return sendStored(c, entry);
    })
    // The district community (contract v0.7).
    .route("/api/v1/food/community", createCommunityRoutes(deps))
    // Community dish prices (contract v0.9).
    .route("/api/v1", createDishPriceRoutes(deps))
    .get("/api/v1/food/health", (c) => healthHandler(c, deps));

  routes.notFound((c) => c.json(errorBody("NOT_FOUND"), 404));
  routes.onError((err, c) => {
    // Detail stays server-side: driver messages can expose hosts and SQL.
    deps.logger.error({ err, request_id: c.req.header("x-request-id") }, "unhandled error");
    return c.json(errorBody("INTERNAL_ERROR"), 500);
  });
  return routes;
}

export type FoodApiApp = ReturnType<typeof createFoodApp>;

/** The production dependencies. Connections open lazily, on first use. */
export function buildDeps(config: Config): FoodAppDeps {
  const { logger, metrics } = createTelemetry(config.telemetry, consoleLogger);
  const cache = createValkeyCache(config.valkeyUrl, { logger, metrics, clock: systemClock });
  const sql = createPgPool(config.databaseUrl);
  const judges = judgesFromConfig(config.moderation);
  return {
    config,
    repo: createFoodRepository(sql),
    community: createCommunityRepository(sql),
    dishPrices: createDishPriceRepository(sql),
    clock: systemClock,
    cache,
    rateLimiter: createRateLimiter({ cache, clock: systemClock }),
    signer: createImgproxySigner(config.imgproxy),
    logger,
    metrics,
    moderator: createReviewModerator({
      judges,
      // Shared by every API instance; Valkey errors fall back to asking the Judge again.
      cache: createVerdictCache(cache),
    }),
    itemModerator: createItemModerator({ judges }),
    dishModerator: createDishPriceModerator({ judges }),
  };
}
