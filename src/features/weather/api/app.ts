import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  ADM2_PCODE_RE,
  type WeatherOverlay,
  WeatherDistrictDetailResponseSchema,
  WeatherOverlayResponseSchema,
} from "../contract/schemas";
import {
  toWeatherDistrictDetailResponse,
  toWeatherOverlayResponse,
} from "../transform";
import { type Clock, systemClock } from "./clock";
import type { WeatherConfig } from "./config";
import { createPgPool } from "./db";
import { errorBody } from "./errors";
import { formatWeatherWeakEtag, matchesIfNoneMatch } from "./etag";
import { healthHandler } from "./health";
import { consoleLogger, type Logger } from "./logger";
import { createWeatherRepository, type WeatherRepository } from "./repository";
import { createValkeyWeatherCache, type WeatherCache } from "./valkey";

export const WEATHER_CACHE_CONTROL = "public, max-age=300, stale-while-revalidate=3600";

export interface WeatherAppDeps {
  readonly config: Pick<WeatherConfig, "corsAllowedOrigins">;
  readonly repo: WeatherRepository;
  readonly cache: WeatherCache;
  readonly clock: Clock;
  readonly logger: Logger;
}

interface ResolvedOverlay {
  readonly overlay: WeatherOverlay | null;
  readonly epoch: number | null;
  readonly hit: boolean;
}

async function resolveOverlay(deps: WeatherAppDeps): Promise<ResolvedOverlay> {
  const snapshot = await deps.cache.readSnapshot();
  if (snapshot.overlay !== null) {
    return { overlay: snapshot.overlay, epoch: snapshot.epoch, hit: true };
  }

  const fromDb = await deps.repo.loadOverlay();
  if (fromDb === null) {
    return { overlay: null, epoch: snapshot.epoch, hit: false };
  }

  let epoch = snapshot.epoch;
  if (snapshot.reachable) {
    const warmedEpoch = await deps.cache.warmOverlay(fromDb);
    if (warmedEpoch !== null) {
      epoch = warmedEpoch;
    }
  }
  return { overlay: fromDb, epoch, hit: false };
}

/**
 * Creates the Hono Weather API application on `/api/v1/weather/*`.
 * Chained route definitions preserve full `hc<WeatherApiApp>` RPC type inference.
 */
export function createWeatherApp(deps: WeatherAppDeps) {
  const { corsAllowedOrigins } = deps.config;

  const routes = new Hono()
    .use(
      "/api/v1/*",
      cors({
        origin: corsAllowedOrigins.includes("*") ? "*" : [...corsAllowedOrigins],
        allowMethods: ["GET", "OPTIONS"],
        allowHeaders: ["If-None-Match", "Content-Type"],
        exposeHeaders: ["ETag"],
        maxAge: 600,
      }),
    )
    .get("/api/v1/weather/overlay", async (c) => {
      const resolved = await resolveOverlay(deps);
      if (resolved.overlay === null) {
        c.header("Cache-Control", "no-store");
        return c.json(errorBody("WEATHER_UNAVAILABLE"), 503);
      }

      const etag = formatWeatherWeakEtag(resolved.epoch, resolved.overlay.issued_at);
      c.header("ETag", etag);
      c.header("Cache-Control", WEATHER_CACHE_CONTROL);
      c.header("Vary", "Origin");
      c.header("X-Cache", resolved.hit ? "HIT" : "MISS");

      if (matchesIfNoneMatch(c.req.header("if-none-match"), etag)) {
        return c.body(null, 304);
      }

      const body = WeatherOverlayResponseSchema.parse(
        toWeatherOverlayResponse(resolved.overlay, deps.clock.now()),
      );
      return c.json(body, 200);
    })
    .get("/api/v1/weather/districts/:pcode", async (c) => {
      const pcode = c.req.param("pcode");
      if (!ADM2_PCODE_RE.test(pcode)) {
        c.header("Cache-Control", "no-store");
        return c.json(errorBody("INVALID_DISTRICT"), 400);
      }

      const resolved = await resolveOverlay(deps);
      if (resolved.overlay === null) {
        c.header("Cache-Control", "no-store");
        return c.json(errorBody("WEATHER_UNAVAILABLE"), 503);
      }

      const detail = toWeatherDistrictDetailResponse(resolved.overlay, pcode);
      if (detail === null) {
        c.header("Cache-Control", "no-store");
        return c.json(errorBody("DISTRICT_NOT_FOUND"), 404);
      }

      const etag = formatWeatherWeakEtag(resolved.epoch, resolved.overlay.issued_at);
      c.header("ETag", etag);
      c.header("Cache-Control", WEATHER_CACHE_CONTROL);
      c.header("Vary", "Origin");
      c.header("X-Cache", resolved.hit ? "HIT" : "MISS");

      if (matchesIfNoneMatch(c.req.header("if-none-match"), etag)) {
        return c.body(null, 304);
      }

      const body = WeatherDistrictDetailResponseSchema.parse(detail);
      return c.json(body, 200);
    })
    .get("/api/v1/weather/health", (c) => healthHandler(c, deps));

  routes.notFound((c) => {
    c.header("Cache-Control", "no-store");
    return c.json(errorBody("NOT_FOUND"), 404);
  });

  routes.onError((err, c) => {
    deps.logger.error(
      { err, request_id: c.req.header("x-request-id") },
      "weather api unhandled error",
    );
    c.header("Cache-Control", "no-store");
    return c.json(errorBody("INTERNAL_ERROR"), 500);
  });

  return routes;
}

export type WeatherApiApp = ReturnType<typeof createWeatherApp>;

/** Builds lazy production dependencies sharing local PostGIS 17 + Valkey 8.1. */
export function buildWeatherDeps(config: WeatherConfig): WeatherAppDeps {
  const logger = consoleLogger;
  return {
    config,
    repo: createWeatherRepository(createPgPool(config.databaseUrl)),
    cache: createValkeyWeatherCache(config.valkeyUrl, { logger }),
    clock: systemClock,
    logger,
  };
}
