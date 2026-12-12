import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TRAVEL_ERROR_CODES } from "../../../contract/enums";
import {
  ApiErrorResponseSchema,
  TravelPinDetailSchema,
  TravelPinsFeatureCollectionSchema,
  TravelSearchResponseSchema,
} from "../../../contract/schemas";
import {
  IMPLEMENTED_CONTRACT_MATRIX,
  MATRIX_SEEDED_PLACE_ID,
  PLANNED_ERROR_CODE_OWNERSHIP,
} from "../../../testdata/contract_matrix";
import type { TravelErrorCode } from "../../../types";
import { createTravelApp } from "../../app";
import { createMemoryTravelCache } from "../../cache";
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

const TEST_VIEW_HMAC_SECRET = "404142434445464748494a4b4c4d4e4f";

const SEED_ROWS: readonly TravelPinRow[] = [
  {
    id: MATRIX_SEEDED_PLACE_ID,
    district_id: "BD3026",
    upazila_id: "BD30262000",
    name_en: "Lalbagh Fort",
    name_bn: "লালবাগ কেল্লা",
    category: "heritage_historical",
    best_seasons: ["winter", "year_round"],
    source: "osm",
    lng: 90.3882,
    lat: 23.7189,
    is_featured: true,
    is_active: true,
    is_hidden: false,
    has_video: true,
    video_count: 1,
    thumbnail_s3_key:
      "photos/travel/7a7e1001-0000-4000-8000-000000000001/a1b2c3d4.webp",
    view_count: 500,
    youtube_view_count: 18000,
    rating: null,
    review_count: 0,
    review_sum: 0,
  },
];

function makeApp(repoDown: boolean) {
  const fixedClock = { now: () => new Date("2026-12-01T12:00:00.000Z") };
  const baseRepo = createInMemoryTravelRepository(SEED_ROWS, "2026-12-01");
  const repo: TravelRepository = repoDown
    ? {
        getDatasetVersion: async () => {
          throw new Error("DB_CONNECTION_REFUSED");
        },
        listPins: async () => {
          throw new Error("DB_CONNECTION_REFUSED");
        },
        getPinDetail: async () => {
          throw new Error("DB_CONNECTION_REFUSED");
        },
        recordView: async () => {
          throw new Error("DB_CONNECTION_REFUSED");
        },
        searchPlaces: async () => {
          throw new Error("DB_CONNECTION_REFUSED");
        },
      }
    : baseRepo;

  return createTravelApp({
    config: {
      corsOrigins: ["https://aparajeyo.com"],
      viewHmacSecretHex: TEST_VIEW_HMAC_SECRET,
    },
    geo: GEO,
    repo,
    cache: createMemoryTravelCache(fixedClock),
    signer: SIGNER,
    clock: fixedClock,
    rateLimiter: createMemoryRateLimiter(fixedClock),
  });
}

describe("travel contract error parity matrix", () => {
  it("accounts for every closed TravelErrorCode with zero orphaned or duplicate ownership", () => {
    const implementedCodes = new Set<TravelErrorCode>();
    for (const row of IMPLEMENTED_CONTRACT_MATRIX) {
      if (row.code !== undefined) implementedCodes.add(row.code);
    }

    const plannedCodes = new Set<TravelErrorCode>();
    for (const planned of PLANNED_ERROR_CODE_OWNERSHIP) {
      assert.equal(
        plannedCodes.has(planned.code),
        false,
        `Duplicate planned ownership for ${planned.code}`,
      );
      assert.equal(
        implementedCodes.has(planned.code),
        false,
        `Error code ${planned.code} is already implemented and must move out of PLANNED_ERROR_CODE_OWNERSHIP`,
      );
      plannedCodes.add(planned.code);
    }

    const accounted = new Set<TravelErrorCode>([
      ...implementedCodes,
      ...plannedCodes,
    ]);
    const missing = TRAVEL_ERROR_CODES.filter((code) => !accounted.has(code));
    assert.deepEqual(missing, []);
  });

  const upApp = makeApp(false);
  const downApp = makeApp(true);

  for (const row of IMPLEMENTED_CONTRACT_MATRIX) {
    it(`${row.method} ${row.path} -> ${row.status}${row.code ? ` ${row.code}` : ""} (${row.name})`, async () => {
      const app = row.repoDown ? downApp : upApp;
      const headers: Record<string, string> = {};
      if (row.repeatFirst !== undefined) {
        headers["x-forwarded-for"] = "203.0.113.250";
      }
      for (let i = 0; i < (row.repeatFirst ?? 0); i += 1) {
        const warmup = await app.request(row.path, { method: row.method, headers });
        assert.equal(warmup.status, 204);
      }

      let res = await app.request(row.path, { method: row.method, headers });

      if (row.revalidate) {
        assert.equal(res.status, 200);
        const etag = res.headers.get("ETag");
        assert.ok(etag !== null);
        res = await app.request(row.path, {
          method: row.method,
          headers: { ...headers, "If-None-Match": etag },
        });
      }

      assert.equal(res.status, row.status);

      if (row.status === 204 || row.status === 304) {
        assert.equal(await res.text(), "");
        return;
      }

      const json: unknown = await res.json();
      if (row.status === 200) {
        if (row.route === "pins") {
          const parsed = TravelPinsFeatureCollectionSchema.parse(json);
          assert.ok(parsed.features.length > 0);
        } else if (row.route === "detail") {
          const parsed = TravelPinDetailSchema.parse(json);
          assert.equal(parsed.id, MATRIX_SEEDED_PLACE_ID);
        } else if (row.route === "search") {
          const parsed = TravelSearchResponseSchema.parse(json);
          assert.ok(parsed.items.length > 0);
        } else {
          assert.deepEqual(json, { status: "ok", overlay: "travel" });
        }
        return;
      }

      const err = ApiErrorResponseSchema.parse(json);
      assert.equal(err.error.code, row.code);
      if (row.status === 429) {
        const retryAfter = Number(res.headers.get("Retry-After"));
        assert.ok(Number.isInteger(retryAfter) && retryAfter > 0);
      }
    });
  }
});
