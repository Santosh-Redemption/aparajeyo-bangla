import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApiErrorResponseSchema } from "../../../contract/schemas";
import { createTravelApp } from "../../app";
import { createMemoryTravelCache } from "../../cache";
import { systemClock } from "../../clock";
import { loadGeoDirectory } from "../../geo";
import { createImgproxySigner } from "../../imgproxy";
import { createMemoryRateLimiter } from "../../ratelimit";
import type { TravelPinRow, TravelRepository } from "../../repository";
import { createInMemoryTravelRepository } from "../support/memory_repo";

const GEO = loadGeoDirectory();

const SIGNER = createImgproxySigner({
  baseUrl: "https://img.aparajeyo.com",
  keyHex: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  saltHex: "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f",
  bucket: "travel-media",
});

const SAMPLE_ROWS: readonly TravelPinRow[] = [
  {
    id: "7a7e1001-0000-4000-8000-000000000001",
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Lalbagh Fort",
    name_bn: "লালবাগ কেল্লা",
    category: "heritage_historical",
    best_seasons: ["winter"],
    source: "osm",
    lng: 90.3882,
    lat: 23.7189,
    is_featured: true,
    is_active: true,
    is_hidden: false,
    has_video: false,
    video_count: 0,
    thumbnail_s3_key: null,
    view_count: 10,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
  },
];

const ALLOWLIST = ["https://aparajeyo.com", "http://localhost:3000"] as const;

function makeCorsApp(repoOverride?: TravelRepository) {
  return createTravelApp({
    config: {
      corsOrigins: ALLOWLIST,
      viewHmacSecretHex: "404142434445464748494a4b4c4d4e4f",
    },
    geo: GEO,
    repo:
      repoOverride ??
      createInMemoryTravelRepository(SAMPLE_ROWS, "2026-12-01"),
    cache: createMemoryTravelCache(),
    signer: SIGNER,
    clock: systemClock,
    rateLimiter: createMemoryRateLimiter(systemClock),
  });
}

describe("CORS allowlist, preflight, and error-path headers", () => {
  it("grants Access-Control-Allow-Origin, Expose-Headers (ETag), and Vary: Origin to listed origins", async () => {
    const app = makeCorsApp();

    for (const origin of ALLOWLIST) {
      const res = await app.request("/api/v1/pins?overlay=travel", {
        headers: { Origin: origin },
      });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("Access-Control-Allow-Origin"), origin);
      const exposed = res.headers.get("Access-Control-Expose-Headers") ?? "";
      assert.ok(exposed.includes("ETag"), `Expected ETag in ${exposed}`);
      const vary = res.headers.get("Vary") ?? "";
      assert.ok(vary.includes("Origin"), `Expected Origin in Vary header: ${vary}`);
    }
  });

  it("denies Access-Control-Allow-Origin to unlisted origins on GET and OPTIONS", async () => {
    const app = makeCorsApp();

    const getRes = await app.request("/api/v1/pins?overlay=travel", {
      headers: { Origin: "https://evil.example" },
    });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get("Access-Control-Allow-Origin"), null);

    const optRes = await app.request("/api/v1/pins?overlay=travel", {
      method: "OPTIONS",
      headers: {
        Origin: "https://evil.example",
        "Access-Control-Request-Method": "GET",
      },
    });
    assert.equal(optRes.headers.get("Access-Control-Allow-Origin"), null);
  });

  it("handles OPTIONS preflight for allowed origins with 204 and required methods/headers", async () => {
    const app = makeCorsApp();

    const res = await app.request("/api/v1/pins?overlay=travel", {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:3000",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "If-None-Match, Content-Type",
      },
    });
    assert.equal(res.status, 204);
    assert.equal(
      res.headers.get("Access-Control-Allow-Origin"),
      "http://localhost:3000",
    );
    const methods = res.headers.get("Access-Control-Allow-Methods") ?? "";
    assert.ok(methods.includes("GET"));
    assert.ok(methods.includes("OPTIONS"));
    const headers = res.headers.get("Access-Control-Allow-Headers") ?? "";
    assert.ok(headers.includes("If-None-Match"));
    assert.ok(headers.includes("Content-Type"));
  });

  it("includes CORS headers on 400 validation errors and 500 internal errors for allowed origins", async () => {
    const app = makeCorsApp();
    const res400 = await app.request("/api/v1/pins?overlay=travel&limit=0", {
      headers: { Origin: "https://aparajeyo.com" },
    });
    assert.equal(res400.status, 400);
    assert.equal(
      res400.headers.get("Access-Control-Allow-Origin"),
      "https://aparajeyo.com",
    );
    assert.equal(
      ApiErrorResponseSchema.parse(await res400.json()).error.code,
      "INVALID_QUERY",
    );

    const baseFailingRepo = createInMemoryTravelRepository(SAMPLE_ROWS, "2026-12-01");
    const failingApp = makeCorsApp({
      ...baseFailingRepo,
      listPins: async () => {
        throw new Error("boom");
      },
    });
    const res500 = await failingApp.request("/api/v1/pins?overlay=travel", {
      headers: { Origin: "http://localhost:3000" },
    });
    assert.equal(res500.status, 500);
    assert.equal(
      res500.headers.get("Access-Control-Allow-Origin"),
      "http://localhost:3000",
    );
    assert.equal(
      ApiErrorResponseSchema.parse(await res500.json()).error.code,
      "INTERNAL_ERROR",
    );
  });
});
