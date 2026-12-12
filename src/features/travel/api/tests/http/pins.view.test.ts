import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ApiErrorResponseSchema,
  TravelPinDetailSchema,
} from "../../../contract/schemas";
import { createTravelApp } from "../../app";
import { createMemoryTravelCache } from "../../cache";
import type { Clock } from "../../clock";
import { loadGeoDirectory } from "../../geo";
import { createImgproxySigner } from "../../imgproxy";
import { createMemoryRateLimiter } from "../../ratelimit";
import type { TravelPinDetailRow } from "../../repository";
import { createInMemoryTravelRepository } from "../support/memory_repo";

const GEO = loadGeoDirectory();

const SIGNER = createImgproxySigner({
  baseUrl: "https://img.aparajeyo.com",
  keyHex: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  saltHex: "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f",
  bucket: "travel-media",
});

const ACTIVE_ID = "7a7e1001-0000-4000-8000-000000000001";
const OTHER_ACTIVE_ID = "7a7e1001-0000-4000-8000-000000000002";
const INACTIVE_ID = "7a7e1001-0000-4000-8000-000000000003";
const HIDDEN_ID = "7a7e1001-0000-4000-8000-000000000004";
const MERGED_ID = "7a7e1001-0000-4000-8000-000000000005";
const FOOD_ID = "7a7e1001-0000-4000-8000-000000000006";
const UNKNOWN_ID = "7a7e1001-0000-4000-8000-00000000ffff";

function createTestRows(): readonly TravelPinDetailRow[] {
  const base = (id: string, extra?: Partial<TravelPinDetailRow>): TravelPinDetailRow => ({
    id,
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Spot",
    name_bn: "স্থান",
    category: "heritage_historical",
    best_seasons: [],
    source: "osm",
    source_id: `node/${id.slice(-4)}`,
    lng: 90.3882,
    lat: 23.7189,
    is_featured: true,
    is_active: true,
    is_hidden: false,
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 0,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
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
    ...extra,
  });

  return [
    base(ACTIVE_ID),
    base(OTHER_ACTIVE_ID),
    base(INACTIVE_ID, { is_active: false }),
    base(HIDDEN_ID, { is_hidden: true }),
    base(MERGED_ID, { merged_into_id: ACTIVE_ID }),
    base(FOOD_ID, { overlay_type: "food" }),
  ];
}

function buildViewTestApp() {
  let currentMs = new Date("2026-12-01T10:15:00.000Z").getTime();
  const clock: Clock = { now: () => new Date(currentMs) };
  const repo = createInMemoryTravelRepository(createTestRows(), "2026-12-01");
  const cache = createMemoryTravelCache(clock);
  const rateLimiter = createMemoryRateLimiter(clock);

  const app = createTravelApp({
    config: {
      corsOrigins: ["https://aparajeyo.com"],
      viewHmacSecretHex: "404142434445464748494a4b4c4d4e4f",
    },
    geo: GEO,
    repo,
    cache,
    signer: SIGNER,
    clock,
    rateLimiter,
  });

  return {
    app,
    repo,
    cache,
    advanceMs(ms: number) {
      currentMs += ms;
    },
  };
}

describe("POST /api/v1/pins/travel/:id/view", () => {
  it("returns 204 with empty body and Cache-Control: no-store for an active place without bumping cache epoch", async () => {
    const { app, repo, cache } = buildViewTestApp();
    const epochBefore = await cache.getEpoch();

    const res = await app.request(`/api/v1/pins/travel/${ACTIVE_ID}/view`, {
      method: "POST",
      headers: { "x-forwarded-for": "203.0.113.10" },
    });

    assert.equal(res.status, 204);
    assert.equal(await res.text(), "");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(await cache.getEpoch(), epochBefore);

    const detail = await repo.getPinDetail(ACTIVE_ID);
    assert.equal(detail?.view_count, 1);
  });

  it("returns 204 for unknown, inactive, hidden, merged, and food IDs without leaking existence", async () => {
    const { app, repo } = buildViewTestApp();
    const invisibleIds = [UNKNOWN_ID, INACTIVE_ID, HIDDEN_ID, MERGED_ID, FOOD_ID];

    for (const id of invisibleIds) {
      const res = await app.request(`/api/v1/pins/travel/${id}/view`, {
        method: "POST",
        headers: { "x-forwarded-for": "203.0.113.11" },
      });
      assert.equal(res.status, 204);
      assert.equal(await res.text(), "");
      assert.equal(res.headers.get("Cache-Control"), "no-store");
    }

    // Active place stayed unaffected.
    assert.equal((await repo.getPinDetail(ACTIVE_ID))?.view_count, 0);
  });

  it("rejects non-UUID-v4 IDs with 400 INVALID_ID", async () => {
    const { app } = buildViewTestApp();
    for (const badId of [
      "not-a-uuid",
      "11111111-1111-1111-8111-111111111111",
      "00000000-0000-0000-0000-000000000000",
    ]) {
      const res = await app.request(`/api/v1/pins/travel/${badId}/view`, {
        method: "POST",
      });
      assert.equal(res.status, 400);
      assert.equal(
        ApiErrorResponseSchema.parse(await res.json()).error.code,
        "INVALID_ID",
      );
    }
  });

  it("deduplicates views per visitor, normalized place ID, and UTC hour bucket", async () => {
    const { app, cache, advanceMs } = buildViewTestApp();
    const postView = (id: string, ip: string) =>
      app.request(`/api/v1/pins/travel/${id}/view`, {
        method: "POST",
        headers: { "x-forwarded-for": ip },
      });

    // Same visitor + uppercase spelling in same hour counts only once.
    assert.equal((await postView(ACTIVE_ID, "203.0.113.20")).status, 204);
    assert.equal((await postView(ACTIVE_ID.toUpperCase(), "203.0.113.20")).status, 204);

    // Different visitor in same hour counts separately.
    assert.equal((await postView(ACTIVE_ID, "203.0.113.21")).status, 204);

    // Advance 1 hour -> same visitor counts again.
    advanceMs(3_600_000);
    assert.equal((await postView(ACTIVE_ID, "203.0.113.20")).status, 204);

    // Detail cache was never touched by view beacons; fresh read sees count = 3.
    const detailRes = await app.request(`/api/v1/pins/travel/${ACTIVE_ID}`);
    assert.equal(detailRes.status, 200);
    const dto = TravelPinDetailSchema.parse(await detailRes.json());
    assert.equal(dto.view_count, 3);
    assert.equal(await cache.getEpoch(), 0);
  });

  it("rate limits the 121st call per IP within 10 minutes and resets after advancing the clock", async () => {
    const { app, repo, advanceMs } = buildViewTestApp();
    const busyIp = "203.0.113.40";
    const freshIp = "203.0.113.41";

    for (let i = 0; i < 120; i += 1) {
      const ok = await app.request(`/api/v1/pins/travel/${ACTIVE_ID}/view`, {
        method: "POST",
        headers: { "x-forwarded-for": busyIp },
      });
      assert.equal(ok.status, 204);
    }

    const blocked = await app.request(
      `/api/v1/pins/travel/${OTHER_ACTIVE_ID}/view`,
      {
        method: "POST",
        headers: { "x-forwarded-for": busyIp },
      },
    );
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get("Cache-Control"), "no-store");
    const retryAfter = Number(blocked.headers.get("Retry-After"));
    assert.ok(Number.isInteger(retryAfter) && retryAfter > 0 && retryAfter <= 600);
    assert.equal(
      ApiErrorResponseSchema.parse(await blocked.json()).error.code,
      "RATE_LIMITED",
    );

    // Blocked request was not counted, and another IP is unaffected.
    assert.equal((await repo.getPinDetail(OTHER_ACTIVE_ID))?.view_count, 0);
    const otherIpRes = await app.request(
      `/api/v1/pins/travel/${OTHER_ACTIVE_ID}/view`,
      {
        method: "POST",
        headers: { "x-forwarded-for": freshIp },
      },
    );
    assert.equal(otherIpRes.status, 204);
    assert.equal((await repo.getPinDetail(OTHER_ACTIVE_ID))?.view_count, 1);

    // Advance past the 10-minute rate-limit window -> busy IP succeeds again.
    advanceMs(600_000);
    const recovered = await app.request(
      `/api/v1/pins/travel/${OTHER_ACTIVE_ID}/view`,
      {
        method: "POST",
        headers: { "x-forwarded-for": busyIp },
      },
    );
    assert.equal(recovered.status, 204);
    assert.equal((await repo.getPinDetail(OTHER_ACTIVE_ID))?.view_count, 2);
  });
});
