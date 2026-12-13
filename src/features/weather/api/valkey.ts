import Redis from "ioredis";
import { type WeatherOverlay, WeatherOverlaySchema } from "../contract/schemas";
import type { Logger } from "./logger";

/** Exact Valkey keys written by `src/features/weather/workers/weather_sync.py`. */
export const WEATHER_OVERLAY_KEY = "weather:overlay:v1";
export const WEATHER_EPOCH_KEY = "weather:epoch";
const DEFAULT_WARM_TTL_SECONDS = 7200;

export interface WeatherCacheSnapshot {
  readonly overlay: WeatherOverlay | null;
  readonly epoch: number | null;
  readonly reachable: boolean;
}

export interface WeatherCacheHealth {
  readonly reachable: boolean;
  readonly epoch: number | null;
}

export interface WeatherCache {
  readSnapshot(): Promise<WeatherCacheSnapshot>;
  warmOverlay(overlay: WeatherOverlay, ttlSeconds?: number): Promise<number | null>;
  readHealth(): Promise<WeatherCacheHealth>;
  close(): void;
}

function parseStoredOverlay(raw: string, logger: Logger): WeatherOverlay | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    const checked = WeatherOverlaySchema.safeParse(parsed);
    if (!checked.success) {
      logger.warn({ issues: checked.error.issues.length }, "unreadable weather:overlay:v1 entry");
      return null;
    }
    return checked.data;
  } catch (err) {
    logger.warn({ err }, "malformed JSON in weather:overlay:v1");
    return null;
  }
}

function parseEpoch(raw: string | null | undefined): number {
  if (raw === null || raw === undefined || raw.trim() === "") return 0;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

/**
 * Valkey 8.1 cache client mirroring `src/features/food/api/valkey.ts`.
 * Fails open on any connection or command error so the API seamlessly falls back to PostgreSQL.
 */
export function createValkeyWeatherCache(url: string, deps: { logger: Logger }): WeatherCache {
  const redis = new Redis(url.replace(/^valkey:\/\//i, "redis://"), {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 1000,
    commandTimeout: 500,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5000),
  });

  redis.on("error", (err) => {
    deps.logger.warn({ err, op: "connect" }, "weather valkey error");
  });

  let connecting: Promise<void> | undefined;
  async function ready(): Promise<void> {
    if (redis.status === "wait") {
      connecting = redis.connect().finally(() => {
        connecting = undefined;
      });
    }
    await connecting;
  }

  return {
    async readSnapshot(): Promise<WeatherCacheSnapshot> {
      try {
        await ready();
        const [rawOverlay, rawEpoch] = await redis.mget(WEATHER_OVERLAY_KEY, WEATHER_EPOCH_KEY);
        const epoch = parseEpoch(rawEpoch);
        const overlay =
          typeof rawOverlay === "string" ? parseStoredOverlay(rawOverlay, deps.logger) : null;
        return { overlay, epoch, reachable: true };
      } catch (err) {
        deps.logger.warn({ err, op: "mget" }, "weather valkey snapshot read failed");
        return { overlay: null, epoch: null, reachable: false };
      }
    },

    async warmOverlay(
      overlay: WeatherOverlay,
      ttlSeconds: number = DEFAULT_WARM_TTL_SECONDS,
    ): Promise<number | null> {
      try {
        await ready();
        const serialized = JSON.stringify(overlay);
        const currentRaw = await redis.get(WEATHER_EPOCH_KEY);
        let epoch = parseEpoch(currentRaw);
        if (epoch <= 0) {
          epoch = await redis.incr(WEATHER_EPOCH_KEY);
        }
        await redis.set(WEATHER_OVERLAY_KEY, serialized, "EX", ttlSeconds);
        return epoch;
      } catch (err) {
        deps.logger.warn({ err, op: "warm" }, "weather valkey warm failed");
        return null;
      }
    },

    async readHealth(): Promise<WeatherCacheHealth> {
      try {
        await ready();
        const rawEpoch = await redis.get(WEATHER_EPOCH_KEY);
        return { reachable: true, epoch: parseEpoch(rawEpoch) };
      } catch (err) {
        deps.logger.warn({ err, op: "health" }, "weather valkey health check failed");
        return { reachable: false, epoch: null };
      }
    },

    close(): void {
      redis.disconnect();
    },
  };
}

/** Deterministic in-memory `WeatherCache` double for unit and HTTP route tests. */
export function createMemoryWeatherCache(initial?: {
  rawOverlay?: string | null;
  epoch?: number;
  reachable?: boolean;
  logger?: Logger;
}): WeatherCache & {
  setRaw(rawOverlay: string | null, epoch?: number): void;
  setReachable(reachable: boolean): void;
  bumpEpoch(): number;
} {
  let rawOverlay: string | null = initial?.rawOverlay ?? null;
  let epoch = initial?.epoch ?? 0;
  let reachable = initial?.reachable ?? true;
  const logger: Logger = initial?.logger ?? { info() {}, warn() {}, error() {} };

  return {
    setRaw(nextOverlay, nextEpoch) {
      rawOverlay = nextOverlay;
      if (nextEpoch !== undefined) epoch = nextEpoch;
    },
    setReachable(nextReachable) {
      reachable = nextReachable;
    },
    bumpEpoch() {
      epoch += 1;
      return epoch;
    },
    async readSnapshot() {
      if (!reachable) return { overlay: null, epoch: null, reachable: false };
      const overlay = rawOverlay !== null ? parseStoredOverlay(rawOverlay, logger) : null;
      return { overlay, epoch, reachable: true };
    },
    async warmOverlay(overlay) {
      if (!reachable) return null;
      rawOverlay = JSON.stringify(overlay);
      if (epoch <= 0) epoch = 1;
      return epoch;
    },
    async readHealth() {
      if (!reachable) return { reachable: false, epoch: null };
      return { reachable: true, epoch };
    },
    close() {},
  };
}
