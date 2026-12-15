import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { createTravelApp } from "./app";
import { systemClock } from "./clock";
import { loadTravelServerConfig, type TravelServerConfig } from "./config";
import { createPgPool } from "./db";
import { loadGeoDirectory } from "./geo";
import { createImgproxySigner } from "./imgproxy";
import { createTravelInternalApp } from "./internal";
import { createPgTravelRepository } from "./repository";
import {
  createRespClient,
  createValkeyRateLimiter,
  createValkeyTravelCache,
} from "./valkey";

export interface BunServerInstance {
  readonly port: number | undefined;
  readonly hostname: string | undefined;
  stop(closeActiveConnections?: boolean): void | Promise<void>;
}

type FetchHandler = (request: Request) => Response | Promise<Response>;

interface BunServeRuntime {
  serve(options: {
    readonly port: number;
    readonly hostname?: string;
    readonly fetch: FetchHandler;
  }): BunServerInstance;
}

const BunServeRuntimeSchema = z.object({
  serve: z.custom<BunServeRuntime["serve"]>(
    (value) => typeof value === "function",
    "Travel API server requires the Bun runtime (Bun.serve)",
  ),
});

function getBunRuntime(): BunServeRuntime {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "Bun");
  const candidate: unknown = descriptor?.value;
  return BunServeRuntimeSchema.parse(candidate);
}

export interface RunningTravelServers {
  readonly publicServer: BunServerInstance;
  readonly internalServer: BunServerInstance;
  readonly shutdown: () => Promise<void>;
}

/**
 * Starts the Travel public HTTP server (`:8004`) and private internal invalidation server (`:8005`)
 * with shared PostGIS pool, Valkey cache/rate-limiter, and graceful shutdown handling.
 */
export function startTravelServers(
  config: TravelServerConfig = loadTravelServerConfig(),
): RunningTravelServers {
  const bunRuntime = getBunRuntime();
  const geo = loadGeoDirectory();
  const sql = createPgPool(config.databaseUrl);
  const valkeyClient = createRespClient(config.valkeyUrl);
  const cache = createValkeyTravelCache(valkeyClient);
  const rateLimiter = createValkeyRateLimiter(valkeyClient);
  const signer = createImgproxySigner({
    baseUrl: config.imgproxyBaseUrl,
    keyHex: config.imgproxyKeyHex,
    saltHex: config.imgproxySaltHex,
    bucket: config.imgproxyBucket,
  });
  const repo = createPgTravelRepository(sql, systemClock);

  const publicApp = createTravelApp({
    config: {
      corsOrigins: config.corsOrigins,
      viewHmacSecretHex: config.viewHmacSecretHex,
      pinsCacheTtlSeconds: config.pinsCacheTtlSeconds,
      detailCacheTtlSeconds: config.detailCacheTtlSeconds,
      searchCacheTtlSeconds: config.searchCacheTtlSeconds,
    },
    geo,
    repo,
    cache,
    signer,
    clock: systemClock,
    rateLimiter,
  });

  const internalApp = createTravelInternalApp({
    cache,
    internalToken: config.internalToken,
  });

  const publicServer = bunRuntime.serve({
    port: config.port,
    fetch: publicApp.fetch,
  });

  const internalServer = bunRuntime.serve({
    hostname: config.internalBindAddr,
    port: config.internalPort,
    fetch: internalApp.fetch,
  });

  let shutdownPromise: Promise<void> | undefined;
  const shutdown = (): Promise<void> => {
    shutdownPromise ??= (async () => {
      await Promise.all([
        Promise.resolve(publicServer.stop(true)),
        Promise.resolve(internalServer.stop(true)),
      ]);
      await Promise.all([
        valkeyClient.quit().catch(() => {}),
        sql.end({ timeout: 5 }).catch(() => {}),
      ]);
    })();
    return shutdownPromise;
  };

  return { publicServer, internalServer, shutdown };
}

const isMainEntry =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainEntry) {
  const running = startTravelServers();

  const onSignal = (): void => {
    void running.shutdown().finally(() => {
      process.exit(0);
    });
  };

  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
}
