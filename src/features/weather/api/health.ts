import type { Context } from "hono";
import {
  type WeatherHealthResponse,
  WeatherHealthResponseSchema,
} from "../contract/schemas";
import type { Logger } from "./logger";
import type { WeatherRepository } from "./repository";
import type { WeatherCache } from "./valkey";

export async function healthHandler(
  c: Context,
  deps: { repo: WeatherRepository; cache: WeatherCache; logger: Logger },
) {
  const [database, cacheHealth] = await Promise.all([
    deps.repo.readHealth().then(
      (res) => ({ db: "ok" as const, issuedAt: res.issuedAt }),
      (err: unknown) => {
        deps.logger.error({ err }, "weather health: database unreachable");
        return { db: "down" as const, issuedAt: null };
      },
    ),
    deps.cache.readHealth(),
  ]);

  const up = database.db === "ok";
  const body: WeatherHealthResponse = WeatherHealthResponseSchema.parse({
    status: up ? "ok" : "down",
    overlay: "weather",
    db: database.db,
    cache: cacheHealth.reachable ? "ok" : "degraded",
    epoch: cacheHealth.epoch,
    issued_at: database.issuedAt,
  });

  c.header("Cache-Control", "no-store");
  return c.json(body, up ? 200 : 503);
}
