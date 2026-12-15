import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import {
  ApiErrorResponseSchema,
  TravelPinsFeatureCollectionSchema,
} from "../../../contract/schemas";
import { createTravelApp } from "../../app";
import { systemClock } from "../../clock";
import { loadTravelServerConfig } from "../../config";
import { loadGeoDirectory } from "../../geo";
import { createImgproxySigner } from "../../imgproxy";
import { createTravelInternalApp } from "../../internal";
import { createMemoryRateLimiter } from "../../ratelimit";
import type { TravelPinDetailRow, TravelRepository } from "../../repository";
import {
  createRespClient,
  createValkeyRateLimiter,
  createValkeyTravelCache,
} from "../../valkey";
import { createInMemoryTravelRepository } from "../support/memory_repo";

const DEFAULT_TEST_VALKEY_URL = "valkey://127.0.0.1:56381";

const TEST_IMGPROXY_KEY_HEX =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const TEST_IMGPROXY_SALT_HEX =
  "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f";
const TEST_VIEW_HMAC_HEX =
  "404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f";
const TEST_INTERNAL_TOKEN = "travel-internal-test-token-at-least-32-chars";

const GEO = loadGeoDirectory();

function getTestValkeyUrl(): string {
  return process.env.TRAVEL_TEST_VALKEY_URL ?? DEFAULT_TEST_VALKEY_URL;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function makePlaceRow(
  id: string,
  nameEn: string,
  nameBn: string,
): TravelPinDetailRow {
  return {
    id,
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: nameEn,
    name_bn: nameBn,
    category: "heritage_historical",
    best_seasons: ["winter"],
    source: "osm",
    lng: 90.3881,
    lat: 23.7189,
    is_featured: true,
    is_active: true,
    is_hidden: false,
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 100,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
    source_id: `node/${id.slice(-8)}`,
    description_en: null,
    description_bn: null,
    address_en: null,
    address_bn: null,
    opening_hours: null,
    entry_fee_note: null,
    phone: null,
    website: null,
    photos: [],
    videos: [],
    updated_at: "2026-12-01T14:30:00+06:00",
  };
}

describe("Valkey 8.1 integration (cache, epoch invalidation, rate limiter, config)", () => {
  it("supports RESP2 get/set round-trips, EX expiration, initial epoch 1, and atomic epoch bumps", async () => {
    const client = createRespClient(getTestValkeyUrl());
    const prefix = `test:${randomUUID()}:`;

    try {
      const pong = await client.ping();
      assert.equal(pong, "PONG");

      const cache = createValkeyTravelCache(client, {
        keyPrefix: prefix,
        epochMemoMs: 500,
      });
      const observerCache = createValkeyTravelCache(client, {
        keyPrefix: prefix,
        epochMemoMs: 0,
      });

      assert.equal(await cache.getEpoch(), 1);
      assert.equal(await observerCache.getEpoch(), 1);

      // UTF-8 bilingual payload round-trip and EX TTL expiry
      await cache.set("greeting", JSON.stringify({ text: "লালবাগ কেল্লা" }), 1);
      assert.equal(
        await cache.get("greeting"),
        JSON.stringify({ text: "লালবাগ কেল্লা" }),
      );

      await sleep(1150);
      assert.equal(await cache.get("greeting"), null);

      const e2 = await cache.bumpEpoch();
      assert.equal(e2, 2);
      assert.equal(await cache.getEpoch(), 2);
      assert.equal(await observerCache.getEpoch(), 2);

      const e3 = await cache.bumpEpoch();
      assert.equal(e3, 3);
      assert.equal(await observerCache.getEpoch(), 3);
    } finally {
      await client.quit();
    }
  });

  it("wires GET /api/v1/pins and POST /internal/v1/cache/invalidate to shared Valkey cache", async () => {
    const client = createRespClient(getTestValkeyUrl());
    const prefix = `test:${randomUUID()}:`;

    try {
      const cache = createValkeyTravelCache(client, {
        keyPrefix: prefix,
        epochMemoMs: 5000,
      });

      const mutableRows: TravelPinDetailRow[] = [
        makePlaceRow(
          "7a7e1001-0000-4000-8000-000000000091",
          "Lalbagh Fort",
          "লালবাগ কেল্লা",
        ),
      ];
      let activeRepo = createInMemoryTravelRepository(mutableRows, "2026-12-01");
      const dynamicRepo: TravelRepository = {
        getDatasetVersion: () => activeRepo.getDatasetVersion(),
        listPins: (q) => activeRepo.listPins(q),
        getPinDetail: (id) => activeRepo.getPinDetail(id),
        recordView: (input) => activeRepo.recordView(input),
        searchPlaces: (q) => activeRepo.searchPlaces(q),
      };

      const signer = createImgproxySigner({
        baseUrl: "https://img.aparajeyo.com",
        keyHex: TEST_IMGPROXY_KEY_HEX,
        saltHex: TEST_IMGPROXY_SALT_HEX,
        bucket: "travel-media",
      });

      const publicApp = createTravelApp({
        config: {
          corsOrigins: ["https://aparajeyo.com"],
          viewHmacSecretHex: TEST_VIEW_HMAC_HEX,
        },
        geo: GEO,
        repo: dynamicRepo,
        cache,
        signer,
        clock: systemClock,
        rateLimiter: createMemoryRateLimiter(systemClock),
      });

      const internalApp = createTravelInternalApp({
        cache,
        internalToken: TEST_INTERNAL_TOKEN,
      });

      const healthRes = await internalApp.request("/internal/v1/health");
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.headers.get("Cache-Control"), "no-store");
      assert.deepEqual(await healthRes.json(), { status: "ok", overlay: "travel" });

      // 1. First GET -> MISS, Second GET -> HIT
      const firstGet = await publicApp.request("/api/v1/pins?overlay=travel");
      assert.equal(firstGet.status, 200);
      assert.equal(firstGet.headers.get("X-Cache"), "MISS");
      const firstBody = TravelPinsFeatureCollectionSchema.parse(await firstGet.json());
      assert.equal(firstBody.metadata.total_count, 1);

      const secondGet = await publicApp.request("/api/v1/pins?overlay=travel");
      assert.equal(secondGet.status, 200);
      assert.equal(secondGet.headers.get("X-Cache"), "HIT");

      // 2. Unauthorized invalidation calls (missing & wrong token) must return 401 without bumping epoch
      const missingAuth = await internalApp.request("/internal/v1/cache/invalidate", {
        method: "POST",
      });
      assert.equal(missingAuth.status, 401);
      assert.equal(missingAuth.headers.get("Cache-Control"), "no-store");
      ApiErrorResponseSchema.parse(await missingAuth.json());

      const wrongAuth = await internalApp.request("/internal/v1/cache/invalidate", {
        method: "POST",
        headers: { Authorization: "Bearer wrong-token" },
      });
      assert.equal(wrongAuth.status, 401);
      assert.equal(wrongAuth.headers.get("Cache-Control"), "no-store");
      ApiErrorResponseSchema.parse(await wrongAuth.json());
      assert.equal(await cache.getEpoch(), 1);

      // Update repository data before bumping epoch
      mutableRows.push(
        makePlaceRow(
          "7a7e1001-0000-4000-8000-000000000092",
          "Ahsan Manzil",
          "আহসান মঞ্জিল",
        ),
      );
      activeRepo = createInMemoryTravelRepository(mutableRows, "2026-12-01");

      // Cached GET still sees 1 pin until invalidated
      const stillCached = await publicApp.request("/api/v1/pins?overlay=travel");
      assert.equal(stillCached.headers.get("X-Cache"), "HIT");
      assert.equal(
        TravelPinsFeatureCollectionSchema.parse(await stillCached.json()).metadata
          .total_count,
        1,
      );

      // 3. Authorized invalidation returns 200 { invalidated: true, epoch: 2 }
      const validAuth = await internalApp.request("/internal/v1/cache/invalidate", {
        method: "POST",
        headers: { Authorization: `Bearer ${TEST_INTERNAL_TOKEN}` },
      });
      assert.equal(validAuth.status, 200);
      assert.equal(validAuth.headers.get("Cache-Control"), "no-store");
      assert.deepEqual(await validAuth.json(), { invalidated: true, epoch: 2 });

      // 4. Next GET misses cache and returns fresh 2-pin repository state
      const afterInvalidate = await publicApp.request("/api/v1/pins?overlay=travel");
      assert.equal(afterInvalidate.status, 200);
      assert.equal(afterInvalidate.headers.get("X-Cache"), "MISS");
      const freshBody = TravelPinsFeatureCollectionSchema.parse(
        await afterInvalidate.json(),
      );
      assert.equal(freshBody.metadata.total_count, 2);
    } finally {
      await client.quit();
    }
  });

  it("enforces distributed rate limits in Valkey and resets after window TTL expires", async () => {
    const client = createRespClient(getTestValkeyUrl());
    const prefix = `test:${randomUUID()}:`;

    try {
      const limiter = createValkeyRateLimiter(client, { keyPrefix: prefix });
      const rlKey = `view:${randomUUID()}`;

      const d1 = await limiter.consume(rlKey, 3, 1);
      assert.deepEqual(d1, { allowed: true, remaining: 2, retryAfterSeconds: 0 });

      const d2 = await limiter.consume(rlKey, 3, 1);
      assert.deepEqual(d2, { allowed: true, remaining: 1, retryAfterSeconds: 0 });

      const d3 = await limiter.consume(rlKey, 3, 1);
      assert.deepEqual(d3, { allowed: true, remaining: 0, retryAfterSeconds: 0 });

      const d4 = await limiter.consume(rlKey, 3, 1);
      assert.equal(d4.allowed, false);
      assert.equal(d4.remaining, 0);
      assert.ok(d4.retryAfterSeconds >= 1);

      await sleep(1150);

      const d5 = await limiter.consume(rlKey, 3, 1);
      assert.deepEqual(d5, { allowed: true, remaining: 2, retryAfterSeconds: 0 });
    } finally {
      await client.quit();
    }
  });

  it("validates loadTravelServerConfig fail-fast on missing or weak secrets", () => {
    const validEnv: Record<string, string> = {
      DATABASE_URL: "postgresql://travel@127.0.0.1:55434/travel",
      VALKEY_URL: "valkey://127.0.0.1:56381",
      IMGPROXY_BASE_URL: "https://img.aparajeyo.com",
      IMGPROXY_KEY: TEST_IMGPROXY_KEY_HEX,
      IMGPROXY_SALT: TEST_IMGPROXY_SALT_HEX,
      VIEW_HMAC_SECRET: TEST_VIEW_HMAC_HEX,
      TRAVEL_INTERNAL_TOKEN: TEST_INTERNAL_TOKEN,
    };

    const parsed = loadTravelServerConfig(validEnv);
    assert.equal(parsed.port, 8004);
    assert.equal(parsed.internalPort, 8005);
    assert.equal(parsed.internalBindAddr, "127.0.0.1");
    assert.equal(parsed.imgproxyBucket, "travel-media");
    assert.deepEqual(parsed.corsOrigins, ["http://localhost:3000"]);
    assert.equal(parsed.pinsCacheTtlSeconds, 3600);
    assert.equal(parsed.detailCacheTtlSeconds, 3600);
    assert.equal(parsed.searchCacheTtlSeconds, 3600);

    for (const requiredKey of Object.keys(validEnv)) {
      const brokenEnv = { ...validEnv };
      delete brokenEnv[requiredKey];
      assert.throws(
        () => loadTravelServerConfig(brokenEnv),
        Error,
        `Expected loadTravelServerConfig to throw when ${requiredKey} is missing`,
      );
    }

    assert.throws(() =>
      loadTravelServerConfig({
        ...validEnv,
        TRAVEL_INTERNAL_TOKEN: "too-short",
      }),
    );
    assert.throws(() =>
      loadTravelServerConfig({
        ...validEnv,
        VIEW_HMAC_SECRET: "not-hex",
      }),
    );
    assert.throws(() =>
      loadTravelServerConfig({
        ...validEnv,
        VALKEY_URL: "http://127.0.0.1:56381",
      }),
    );
  });
});

