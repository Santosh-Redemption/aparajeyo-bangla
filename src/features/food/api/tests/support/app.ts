// Composes the real application the way server.ts does, against a test database.
import { fileURLToPath } from "node:url";
import type { CommunityMenusMode, CommunityMode } from "../../../types";
import { createFoodApp } from "../../app";
import { systemClock, type Clock } from "../../clock";
import { createItemModerator, type ItemModerator } from "../../community_moderation";
import { createCommunityRepository } from "../../community_repository";
import { loadGeoCodes } from "../../config";
import { createPgPool } from "../../db";
import { createDishPriceModerator, type DishPriceModerator } from "../../dish_price_moderation";
import { createDishPriceRepository } from "../../dish_price_repository";
import type { ImgproxySigner } from "../../imgproxy";
import type { Logger } from "../../logger";
import { createMetrics } from "../../metrics";
import { createReviewModerator, type ReviewModerator } from "../../moderation";
import { createRateLimiter } from "../../ratelimit";
import { createFoodRepository } from "../../repository";
import { createValkeyCache } from "../../valkey";
import { createInMemoryReader } from "./metrics";

interface LogEntry {
  level: "info" | "warn" | "error";
  context: Record<string, unknown>;
  message: string;
}

export const CLOSED_DATABASE_URL = "postgresql://nobody@127.0.0.1:1/nowhere";

const { districtIds, upazilaDistricts } = loadGeoCodes(
  fileURLToPath(new URL("../../../data/geo_codes.v03.json", import.meta.url)),
);

/** Cache tests pass a real Valkey. Everything else runs with the cache unreachable. */
const CLOSED_VALKEY_URL = "redis://127.0.0.1:1/0";

export interface TestAppOptions {
  databaseUrl: string;
  valkeyUrl?: string;
  clock?: Clock;
  signer?: ImgproxySigner;
  /** The search threshold, as FOOD_SEARCH_WORD_SIMILARITY sets it. Default: its default, 0.3. */
  wordSimilarity?: number;
  /** FOOD_COMMUNITY_MODE. Default: its default, "off". */
  communityMode?: CommunityMode;
  /** FOOD_COMMUNITY_MENUS_MODE. Default: its default, "off". */
  communityMenusMode?: CommunityMenusMode;
  /** Default: Layer 1 only, as without AI keys. Review tests pass Judges built with customJudge. */
  moderator?: ReviewModerator;
  /** The same for posts and replies. Default: the rules only. */
  itemModerator?: ItemModerator;
  /** The same for community dish prices. Default: the rules only. */
  dishModerator?: DishPriceModerator;
}

const FAKE_SIGNER: ImgproxySigner = { sign: (s3Key, width) => `https://img.example.test/${width}/${s3Key}` };

export function createTestApp({
  databaseUrl,
  valkeyUrl = CLOSED_VALKEY_URL,
  clock = systemClock,
  signer = FAKE_SIGNER,
  moderator = createReviewModerator({ judges: [] }),
  itemModerator = createItemModerator({ judges: [] }),
  dishModerator = createDishPriceModerator({ judges: [] }),
  wordSimilarity = 0.3,
  communityMode = "off",
  communityMenusMode = "off",
}: TestAppOptions) {
  const sql = createPgPool(databaseUrl);
  const logs: LogEntry[] = [];
  const logger: Logger = {
    info: (context, message) => void logs.push({ level: "info", context, message }),
    warn: (context, message) => void logs.push({ level: "warn", context, message }),
    error: (context, message) => void logs.push({ level: "error", context, message }),
  };
  const telemetry = createInMemoryReader();
  const metrics = createMetrics([telemetry.reader]);
  const cache = createValkeyCache(valkeyUrl, { logger, metrics, clock });
  const app = createFoodApp({
    config: {
      districtIds,
      upazilaDistricts,
      corsAllowedOrigins: ["https://map.example.test"],
      // Tests choose the client IP through this header, as a trusted proxy would.
      reviews: { hashSecretHex: "03".repeat(32), clientIpHeader: "x-forwarded-for" },
      search: { wordSimilarity },
      community: { mode: communityMode },
      communityMenus: { mode: communityMenusMode },
    },
    repo: createFoodRepository(sql),
    community: createCommunityRepository(sql),
    dishPrices: createDishPriceRepository(sql),
    clock,
    cache,
    rateLimiter: createRateLimiter({ cache, clock }),
    signer,
    logger,
    metrics,
    moderator,
    itemModerator,
    dishModerator,
  });

  async function close(): Promise<void> {
    cache.close();
    await sql.end({ timeout: 1 });
  }

  return { app, cache, logs, metrics: telemetry, close };
}

export type TestApp = ReturnType<typeof createTestApp>;
