import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  TravelPinDetailSchema,
  TravelPinsFeatureCollectionSchema,
  TravelSearchResponseSchema,
} from "../contract/schemas";
import type {
  TravelPinDetail,
  TravelPinsFeatureCollection,
  TravelSearchResponse,
} from "../types";
import {
  buildDetailCacheKey,
  buildPinsCacheKey,
  buildSearchCacheKey,
  computeWeakEtag,
  matchesIfNoneMatch,
  type TravelCache,
} from "./cache";
import type { Clock } from "./clock";
import { TravelApiError, toErrorResponse } from "./errors";
import type { GeoDirectory } from "./geo";
import type { ImgproxySigner } from "./imgproxy";
import {
  mapDetailRowToDto,
  mapPinsToFeatureCollection,
  mapSearchResultToResponse,
} from "./mappers";
import {
  assertValidHmacSecretHex,
  createVisitorHash,
  extractClientIp,
  formatHourBucket,
  type TravelRateLimiter,
} from "./ratelimit";
import type { TravelRepository } from "./repository";
import {
  parseTravelPinsQuery,
  parseTravelPlaceId,
  parseTravelSearchQuery,
} from "./validation";

const DEFAULT_PINS_CACHE_TTL_SECONDS = 3600;
const DEFAULT_DETAIL_CACHE_TTL_SECONDS = 3600;
const DEFAULT_SEARCH_CACHE_TTL_SECONDS = 3600;
const DEFAULT_VIEW_RATE_LIMIT_MAX = 120;
const DEFAULT_VIEW_RATE_LIMIT_WINDOW_SECONDS = 600;

export interface TravelAppConfig {
  readonly corsOrigins: readonly string[];
  readonly viewHmacSecretHex: string;
  readonly pinsCacheTtlSeconds?: number;
  readonly detailCacheTtlSeconds?: number;
  readonly searchCacheTtlSeconds?: number;
  readonly viewRateLimitMax?: number;
  readonly viewRateLimitWindowSeconds?: number;
}

export interface TravelAppDeps {
  readonly config: TravelAppConfig;
  readonly geo: GeoDirectory;
  readonly repo: TravelRepository;
  readonly cache: TravelCache;
  readonly signer: ImgproxySigner;
  readonly clock: Clock;
  readonly rateLimiter: TravelRateLimiter;
}

function readCachedCollection(raw: string): TravelPinsFeatureCollection | null {
  try {
    const parsedJson: unknown = JSON.parse(raw);
    const checked = TravelPinsFeatureCollectionSchema.safeParse(parsedJson);
    return checked.success ? checked.data : null;
  } catch {
    return null;
  }
}

function readCachedDetail(raw: string): TravelPinDetail | null {
  try {
    const parsedJson: unknown = JSON.parse(raw);
    const checked = TravelPinDetailSchema.safeParse(parsedJson);
    return checked.success ? checked.data : null;
  } catch {
    return null;
  }
}

function readCachedSearch(raw: string): TravelSearchResponse | null {
  try {
    const parsedJson: unknown = JSON.parse(raw);
    const checked = TravelSearchResponseSchema.safeParse(parsedJson);
    return checked.success ? checked.data : null;
  } catch {
    return null;
  }
}

/** Creates the Travel Hono application with chained routes so `hc<TravelApiApp>` stays strongly typed. */
export function createTravelApp(deps: TravelAppDeps) {
  // Fail-fast on missing or weak HMAC secret at app composition time.
  assertValidHmacSecretHex(deps.config.viewHmacSecretHex);

  const pinsTtlSeconds =
    deps.config.pinsCacheTtlSeconds ?? DEFAULT_PINS_CACHE_TTL_SECONDS;
  const detailTtlSeconds =
    deps.config.detailCacheTtlSeconds ?? DEFAULT_DETAIL_CACHE_TTL_SECONDS;
  const searchTtlSeconds =
    deps.config.searchCacheTtlSeconds ?? DEFAULT_SEARCH_CACHE_TTL_SECONDS;
  const viewRateLimitMax =
    deps.config.viewRateLimitMax ?? DEFAULT_VIEW_RATE_LIMIT_MAX;
  const viewRateLimitWindowSeconds =
    deps.config.viewRateLimitWindowSeconds ??
    DEFAULT_VIEW_RATE_LIMIT_WINDOW_SECONDS;
  const { corsOrigins } = deps.config;

  const app = new Hono()
    .use(
      "/api/v1/*",
      cors({
        origin: corsOrigins.includes("*") ? "*" : [...corsOrigins],
        allowMethods: ["GET", "POST", "OPTIONS"],
        allowHeaders: ["If-None-Match", "Content-Type"],
        exposeHeaders: ["ETag", "Retry-After"],
        maxAge: 600,
      }),
    )
    .get("/api/v1/travel/health", (c) => {
      c.header("Cache-Control", "no-store");
      return c.json({ status: "ok", overlay: "travel" }, 200);
    })
    .get("/api/v1/pins", async (c) => {
      const query = parseTravelPinsQuery(c.req.query(), deps.geo);
      const [epoch, datasetVersion] = await Promise.all([
        deps.cache.getEpoch(),
        deps.repo.getDatasetVersion(),
      ]);
      const cacheKey = buildPinsCacheKey({ datasetVersion, epoch, query });

      const cachedRaw = await deps.cache.get(cacheKey);
      let collection = cachedRaw !== null ? readCachedCollection(cachedRaw) : null;
      const cacheHit = collection !== null;

      if (collection === null) {
        const result = await deps.repo.listPins(query);
        const mapped = mapPinsToFeatureCollection(result, query, deps.signer);
        collection = TravelPinsFeatureCollectionSchema.parse(mapped);
        await deps.cache.set(cacheKey, JSON.stringify(collection), pinsTtlSeconds);
      }

      const serialized = JSON.stringify(collection);
      const etag = computeWeakEtag(serialized);

      c.header("ETag", etag);
      c.header("Cache-Control", "public, max-age=60");
      c.header("Access-Control-Expose-Headers", "ETag");
      c.header("Vary", "Origin");
      c.header("X-Cache", cacheHit ? "HIT" : "MISS");

      if (matchesIfNoneMatch(c.req.header("if-none-match"), etag)) {
        return c.body(null, 304);
      }

      return c.json(collection, 200);
    })
    .get("/api/v1/pins/travel/:id", async (c) => {
      const id = parseTravelPlaceId(c.req.param("id"));
      const [epoch, datasetVersion] = await Promise.all([
        deps.cache.getEpoch(),
        deps.repo.getDatasetVersion(),
      ]);
      const cacheKey = buildDetailCacheKey({ datasetVersion, epoch, id });

      const cachedRaw = await deps.cache.get(cacheKey);
      let detail = cachedRaw !== null ? readCachedDetail(cachedRaw) : null;
      const cacheHit = detail !== null;

      if (detail === null) {
        const row = await deps.repo.getPinDetail(id);
        if (row === null) {
          throw new TravelApiError(404, "TRAVEL_PLACE_NOT_FOUND");
        }
        const mapped = mapDetailRowToDto(row, deps.geo, deps.signer);
        detail = TravelPinDetailSchema.parse(mapped);
        await deps.cache.set(cacheKey, JSON.stringify(detail), detailTtlSeconds);
      }

      const serialized = JSON.stringify(detail);
      const etag = computeWeakEtag(serialized);

      c.header("ETag", etag);
      c.header("Cache-Control", "public, max-age=300");
      c.header("Access-Control-Expose-Headers", "ETag");
      c.header("Vary", "Origin");
      c.header("X-Cache", cacheHit ? "HIT" : "MISS");

      if (matchesIfNoneMatch(c.req.header("if-none-match"), etag)) {
        return c.body(null, 304);
      }

      return c.json(detail, 200);
    })
    .post("/api/v1/pins/travel/:id/view", async (c) => {
      const id = parseTravelPlaceId(c.req.param("id"));
      const visitorHash = createVisitorHash(
        extractClientIp(c.req.raw.headers),
        deps.config.viewHmacSecretHex,
      );

      const decision = await deps.rateLimiter.consume(
        `travel:view:${visitorHash}`,
        viewRateLimitMax,
        viewRateLimitWindowSeconds,
      );
      if (!decision.allowed) {
        throw new TravelApiError(429, "RATE_LIMITED", undefined, {
          retryAfterSeconds: decision.retryAfterSeconds,
        });
      }

      await deps.repo.recordView({
        placeId: id,
        visitorHash,
        hourBucket: formatHourBucket(deps.clock.now()),
      });

      c.header("Cache-Control", "no-store");
      return c.body(null, 204);
    })
    .get("/api/v1/travel/search", async (c) => {
      const query = parseTravelSearchQuery(c.req.query(), deps.geo);
      const [epoch, datasetVersion] = await Promise.all([
        deps.cache.getEpoch(),
        deps.repo.getDatasetVersion(),
      ]);
      const cacheKey = buildSearchCacheKey({ datasetVersion, epoch, query });

      const cachedRaw = await deps.cache.get(cacheKey);
      let payload = cachedRaw !== null ? readCachedSearch(cachedRaw) : null;
      const cacheHit = payload !== null;

      if (payload === null) {
        const result = await deps.repo.searchPlaces(query);
        const mapped = mapSearchResultToResponse(result, query, deps.signer);
        payload = TravelSearchResponseSchema.parse(mapped);
        await deps.cache.set(cacheKey, JSON.stringify(payload), searchTtlSeconds);
      }

      const serialized = JSON.stringify(payload);
      const etag = computeWeakEtag(serialized);

      c.header("ETag", etag);
      c.header("Cache-Control", "public, max-age=60");
      c.header("Access-Control-Expose-Headers", "ETag");
      c.header("Vary", "Origin");
      c.header("X-Cache", cacheHit ? "HIT" : "MISS");

      if (matchesIfNoneMatch(c.req.header("if-none-match"), etag)) {
        return c.body(null, 304);
      }

      return c.json(payload, 200);
    });

  app.notFound((c) => {
    const errRes = toErrorResponse(
      new TravelApiError(404, "NOT_FOUND", "Route not found."),
    );
    c.header("Cache-Control", "no-store");
    return c.json(errRes.body, errRes.status);
  });

  app.onError((err, c) => {
    const errRes = toErrorResponse(err);
    if (errRes.status >= 500) {
      console.error("[travel-api] unhandled internal error", {
        method: c.req.method,
        path: c.req.path,
        err,
      });
    }
    c.header("Cache-Control", "no-store");
    if (errRes.retryAfterSeconds !== undefined) {
      c.header("Retry-After", String(errRes.retryAfterSeconds));
    }
    return c.json(errRes.body, errRes.status);
  });

  return app;
}

export type TravelApiApp = ReturnType<typeof createTravelApp>;
