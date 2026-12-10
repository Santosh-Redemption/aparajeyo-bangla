// Profiles the warm `featured` (1,006-pin) cache-hit path of the API (Guide §10.1, Slice 4.9).
//   FOOD_PROFILE_VALKEY_URL=redis://127.0.0.1:56379/0 bun perf/profile-warm-featured.ts
// Needs a Valkey whose epoch may be bumped (docker-compose.test.yml). It stubs the repository, so the
// numbers are the API's own CPU: Valkey read, JSON parse, schema parse, JSON serialize, ETag.
import { createHash } from "node:crypto";
import { FoodPinsFeatureCollectionSchema } from "../contract/schemas";
import { createFoodApp } from "../api/app";
import { systemClock } from "../api/clock";
import { createMetrics } from "../api/metrics";
import { createRateLimiter } from "../api/ratelimit";
import { createValkeyCache } from "../api/valkey";
import type { PinRow, FoodRepository } from "../api/repository";

const PINS = 1006;
const ITERATIONS = 400;
const valkeyUrl = process.env.FOOD_PROFILE_VALKEY_URL ?? "redis://127.0.0.1:56379/0";

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const rows: PinRow[] = Array.from({ length: PINS }, (_, n): PinRow => ({
  id: uuid(n),
  lng: 90 + (n % 100) / 100,
  lat: 23 + (n % 70) / 100,
  district_id: "BD3026",
  upazila_id: "BD30260014",
  name_en: `Biryani House number ${n}`,
  name_bn: `বিরিয়ানি হাউস ${n}`,
  category: "restaurant",
  has_video: n % 3 === 0,
  thumb_s3_key: n % 2 === 0 ? `photos/${n}.jpg` : null,
  source: "osm",
}));

const signer = { sign: (key: string, width: number) => `https://img.example.test/insecure/${width}/${key}.jpg` };
const logger = { info() {}, warn() {}, error() {} };
const metrics = createMetrics();
const cache = createValkeyCache(valkeyUrl, { logger, metrics, clock: systemClock });
let repoCalls = 0;
const repo = {
  getDatasetVersion: async () => "2026-11-30",
  findPins: async () => (repoCalls++, rows),
} as unknown as FoodRepository;
const app = createFoodApp({
  config: {
    districtIds: new Set(["BD3026"]) as never,
    upazilaDistricts: new Map(),
    corsAllowedOrigins: ["https://map.example.test"],
    reviews: { hashSecretHex: "00".repeat(32), clientIpHeader: null }, // unused: no review is posted
    search: { wordSimilarity: 0.3 }, // unused: no search is made
  },
  repo,
  cache,
  rateLimiter: createRateLimiter({ cache, clock: systemClock }),
  signer,
  logger,
  metrics,
});

const stats = (samples: number[]) => {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
  return `p50 ${at(0.5).toFixed(2)} ms  p95 ${at(0.95).toFixed(2)} ms  max ${at(1).toFixed(2)} ms`;
};
function time<T>(label: string, work: () => T, runs = ITERATIONS): T {
  let result!: T;
  const samples: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    result = work();
    samples.push(performance.now() - t);
  }
  console.log(label.padEnd(44), stats(samples));
  return result;
}

await cache.bumpEpoch("profile run"); // a new epoch: the first request is a miss
const miss = await app.request("/api/v1/pins?overlay=food"); // fills the cache
const missBody = await miss.text();
console.log(`payload ${(missBody.length / 1024).toFixed(0)} KiB, X-Cache ${miss.headers.get("x-cache")}, ETag ${miss.headers.get("etag")}`);

// --- stages, in isolation ---
const parsedJson = time("JSON.parse(payload)", () => JSON.parse(missBody));
time("zod FoodPinsFeatureCollectionSchema.parse", () => FoodPinsFeatureCollectionSchema.parse(parsedJson));
time("JSON.stringify(value)", () => JSON.stringify(parsedJson));
time("sha1 of payload (ETag)", () => createHash("sha1").update(missBody).digest("base64"));

// --- the whole request, as k6 sends it ---
const hit = await app.request("/api/v1/pins?overlay=food");
const hitBody = await hit.text();
console.log(`hit X-Cache ${hit.headers.get("x-cache")}, byte-identical to miss: ${hitBody === missBody}, same ETag: ${hit.headers.get("etag") === miss.headers.get("etag")}`);
const samples: number[] = [];
for (let i = 0; i < ITERATIONS; i++) {
  const t = performance.now();
  const res = await app.request("/api/v1/pins?overlay=food");
  await res.arrayBuffer();
  samples.push(performance.now() - t);
}
console.log("whole warm request".padEnd(44), stats(samples));
console.log(`repository calls after warm-up: ${repoCalls} (must stay 1)`);
cache.close();
process.exit(0);
