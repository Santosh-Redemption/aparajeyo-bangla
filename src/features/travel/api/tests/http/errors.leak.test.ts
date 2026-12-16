import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApiErrorResponseSchema } from "../../../contract/schemas";
import { createTravelApp, type TravelAppDeps } from "../../app";
import { createMemoryTravelCache, type TravelCache } from "../../cache";
import { systemClock } from "../../clock";
import { loadGeoDirectory } from "../../geo";
import { createImgproxySigner, type ImgproxySigner } from "../../imgproxy";
import { createMemoryRateLimiter, type TravelRateLimiter } from "../../ratelimit";
import type { TravelPinRow, TravelRepository } from "../../repository";
import { createInMemoryTravelRepository } from "../support/memory_repo";

const GEO = loadGeoDirectory();

const CLEAN_SIGNER = createImgproxySigner({
  baseUrl: "https://img.aparajeyo.com",
  keyHex: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  saltHex: "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f",
  bucket: "travel-media",
});

const TEST_PLACE_ID = "7a7e1001-0000-4000-8000-000000000001";

const SAMPLE_ROWS: readonly TravelPinRow[] = [
  {
    id: TEST_PLACE_ID,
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
    thumbnail_s3_key:
      "photos/travel/7a7e1001-0000-4000-8000-000000000001/a1b2c3d4.webp",
    view_count: 10,
    youtube_view_count: 0,
    rating: null,
    review_count: 0,
    review_sum: 0,
  },
];

const CANARIES = [
  "SELECT * FROM public.places",
  "postgres://travel_svc:supersecret@db.internal:5432/aparajeyo",
  "IMGPROXY_KEY=deadbeefcafebabe",
  "/srv/aparajeyo/internal/travel/repo.ts:142",
  "ECONNREFUSED 10.0.0.12:5432",
] as const;

const SENSITIVE_ERROR_MESSAGE = `${CANARIES.join(" | ")}`;

function makeDeps(overrides: Partial<TravelAppDeps>): TravelAppDeps {
  return {
    config: {
      corsOrigins: ["https://aparajeyo.com"],
      viewHmacSecretHex: "404142434445464748494a4b4c4d4e4f",
    },
    geo: GEO,
    repo: createInMemoryTravelRepository(SAMPLE_ROWS, "2026-12-01"),
    cache: createMemoryTravelCache(),
    signer: CLEAN_SIGNER,
    clock: systemClock,
    rateLimiter: createMemoryRateLimiter(systemClock),
    ...overrides,
  };
}

async function assertSanitized500(res: Response, seamName: string) {
  assert.equal(res.status, 500, `Expected 500 when ${seamName} fails`);
  assert.equal(res.headers.get("Cache-Control"), "no-store");

  for (const [, headerVal] of res.headers.entries()) {
    for (const canary of CANARIES) {
      assert.equal(
        headerVal.includes(canary),
        false,
        `Header leaked canary "${canary}" on ${seamName}`,
      );
    }
  }

  const rawBody = await res.text();
  for (const canary of CANARIES) {
    assert.equal(
      rawBody.includes(canary),
      false,
      `Body leaked canary "${canary}" on ${seamName}`,
    );
  }
  assert.equal(/\bat\s+\S+\s+\(/.test(rawBody), false, "Body leaked stack frame");

  const parsedJson: unknown = JSON.parse(rawBody);
  const parsed = ApiErrorResponseSchema.parse(parsedJson);
  assert.deepEqual(parsed, {
    error: {
      code: "INTERNAL_ERROR",
      message: "Internal server error.",
    },
  });
  assert.equal(parsed.error.details, undefined);
}

describe("HTTP 500 error leak prevention & Cache-Control: no-store on errors", () => {
  const baseRepo = createInMemoryTravelRepository(SAMPLE_ROWS, "2026-12-01");
  const baseCache = createMemoryTravelCache();

  const failingCases: readonly {
    readonly seamName: string;
    readonly method: "GET" | "POST";
    readonly path: string;
    readonly override: Partial<TravelAppDeps>;
  }[] = [
    {
      seamName: "repo.listPins",
      method: "GET",
      path: "/api/v1/pins?overlay=travel",
      override: {
        repo: {
          ...baseRepo,
          listPins: async () => {
            throw new Error(SENSITIVE_ERROR_MESSAGE);
          },
        } satisfies TravelRepository,
      },
    },
    {
      seamName: "repo.getDatasetVersion",
      method: "GET",
      path: "/api/v1/pins?overlay=travel",
      override: {
        repo: {
          ...baseRepo,
          getDatasetVersion: async () => {
            throw new Error(SENSITIVE_ERROR_MESSAGE);
          },
        } satisfies TravelRepository,
      },
    },
    {
      seamName: "cache.get",
      method: "GET",
      path: "/api/v1/pins?overlay=travel",
      override: {
        cache: {
          ...baseCache,
          get: async () => {
            throw new Error(SENSITIVE_ERROR_MESSAGE);
          },
        } satisfies TravelCache,
      },
    },
    {
      seamName: "cache.getEpoch",
      method: "GET",
      path: "/api/v1/pins?overlay=travel",
      override: {
        cache: {
          ...baseCache,
          getEpoch: async () => {
            throw new Error(SENSITIVE_ERROR_MESSAGE);
          },
        } satisfies TravelCache,
      },
    },
    {
      seamName: "signer.sign",
      method: "GET",
      path: "/api/v1/pins?overlay=travel",
      override: {
        signer: {
          ...CLEAN_SIGNER,
          sign: () => {
            throw new Error(SENSITIVE_ERROR_MESSAGE);
          },
        } satisfies ImgproxySigner,
      },
    },
    {
      seamName: "repo.getPinDetail",
      method: "GET",
      path: `/api/v1/pins/travel/${TEST_PLACE_ID}`,
      override: {
        repo: {
          ...baseRepo,
          getPinDetail: async () => {
            throw new Error(SENSITIVE_ERROR_MESSAGE);
          },
        } satisfies TravelRepository,
      },
    },
    {
      seamName: "repo.recordView",
      method: "POST",
      path: `/api/v1/pins/travel/${TEST_PLACE_ID}/view`,
      override: {
        repo: {
          ...baseRepo,
          recordView: async () => {
            throw new Error(SENSITIVE_ERROR_MESSAGE);
          },
        } satisfies TravelRepository,
      },
    },
    {
      seamName: "repo.searchPlaces",
      method: "GET",
      path: "/api/v1/travel/search?q=Lalbagh",
      override: {
        repo: {
          ...baseRepo,
          searchPlaces: async () => {
            throw new Error(SENSITIVE_ERROR_MESSAGE);
          },
        } satisfies TravelRepository,
      },
    },
    {
      seamName: "rateLimiter.consume",
      method: "POST",
      path: `/api/v1/pins/travel/${TEST_PLACE_ID}/view`,
      override: {
        rateLimiter: {
          consume: async () => {
            throw new Error(SENSITIVE_ERROR_MESSAGE);
          },
        } satisfies TravelRateLimiter,
      },
    },
  ];

  for (const entry of failingCases) {
    it(`never leaks internals when ${entry.seamName} throws`, async () => {
      const app = createTravelApp(makeDeps(entry.override));
      const res = await app.request(entry.path, {
        method: entry.method,
        headers: { Origin: "https://aparajeyo.com" },
      });
      await assertSanitized500(res, entry.seamName);
    });
  }

  it("logs unexpected 500 errors to stderr while keeping the HTTP body sanitized", async () => {
    const originalError = console.error;
    const captured: unknown[][] = [];
    console.error = (...args: unknown[]) => {
      captured.push(args);
    };

    try {
      const app = createTravelApp(
        makeDeps({
          repo: {
            ...baseRepo,
            listPins: async () => {
              throw new Error(SENSITIVE_ERROR_MESSAGE);
            },
          } satisfies TravelRepository,
        }),
      );
      const res = await app.request("/api/v1/pins?overlay=travel");
      await assertSanitized500(res, "stderr logging check");
      assert.equal(captured.length, 1);
      const firstLog = captured[0]?.map((entry) => String(entry)).join(" ") ?? "";
      assert.ok(firstLog.includes("unhandled internal error"));
    } finally {
      console.error = originalError;
    }
  });

  it("marks 4xx client error responses with Cache-Control: no-store", async () => {
    const app = createTravelApp(makeDeps({}));
    const badRes = await app.request("/api/v1/pins?overlay=travel&district_id=BD9999");
    assert.equal(badRes.status, 400);
    assert.equal(badRes.headers.get("Cache-Control"), "no-store");
  });
});
