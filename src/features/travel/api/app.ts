import { Hono } from "hono";
import { cors } from "hono/cors";
import { TravelPinsFeatureCollectionSchema } from "../contract/schemas";
import type { TravelPinsFeatureCollection } from "../types";
import {
  buildPinsCacheKey,
  computeWeakEtag,
  matchesIfNoneMatch,
  type TravelCache,
} from "./cache";
import { TravelApiError, toErrorResponse } from "./errors";
import type { GeoDirectory } from "./geo";
import type { ImgproxySigner } from "./imgproxy";
import { mapPinsToFeatureCollection } from "./mappers";
import type { TravelRepository } from "./repository";
import { parseTravelPinsQuery } from "./validation";

const DEFAULT_PINS_CACHE_TTL_SECONDS = 3600;

export interface TravelAppConfig {
  readonly corsOrigins: readonly string[];
  readonly pinsCacheTtlSeconds?: number;
}

export interface TravelAppDeps {
  readonly config: TravelAppConfig;
  readonly geo: GeoDirectory;
  readonly repo: TravelRepository;
  readonly cache: TravelCache;
  readonly signer: ImgproxySigner;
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

/** Creates the Travel Hono application with chained routes so `hc<TravelApiApp>` stays strongly typed. */
export function createTravelApp(deps: TravelAppDeps) {
  const pinsTtlSeconds =
    deps.config.pinsCacheTtlSeconds ?? DEFAULT_PINS_CACHE_TTL_SECONDS;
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
    c.header("Cache-Control", "no-store");
    if (errRes.retryAfterSeconds !== undefined) {
      c.header("Retry-After", String(errRes.retryAfterSeconds));
    }
    return c.json(errRes.body, errRes.status);
  });

  return app;
}

export type TravelApiApp = ReturnType<typeof createTravelApp>;
