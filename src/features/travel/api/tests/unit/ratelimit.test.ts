import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createTravelApp } from "../../app";
import { createMemoryTravelCache } from "../../cache";
import type { Clock } from "../../clock";
import { loadGeoDirectory } from "../../geo";
import { createImgproxySigner } from "../../imgproxy";
import {
  assertValidHmacSecretHex,
  createMemoryRateLimiter,
  createVisitorHash,
  extractClientIp,
  formatHourBucket,
} from "../../ratelimit";
import { createInMemoryTravelRepository } from "../support/memory_repo";

function createMutableClock(initialIso = "2026-12-01T10:00:00.000Z") {
  let currentMs = new Date(initialIso).getTime();
  const clock: Clock = {
    now: () => new Date(currentMs),
  };
  return {
    clock,
    advanceMs(ms: number) {
      currentMs += ms;
    },
  };
}

describe("createMemoryRateLimiter", () => {
  it("enforces limit, computes exact Retry-After from Clock, and resets after expiry", async () => {
    const { clock, advanceMs } = createMutableClock("2026-12-01T10:00:00.000Z");
    const limiter = createMemoryRateLimiter(clock);

    const first = await limiter.consume("travel:view:hash1", 2, 10);
    assert.deepEqual(first, { allowed: true, remaining: 1, retryAfterSeconds: 0 });

    advanceMs(3_500);
    const second = await limiter.consume("travel:view:hash1", 2, 10);
    assert.deepEqual(second, { allowed: true, remaining: 0, retryAfterSeconds: 0 });

    // Window started at t=0 for 10s, now at t=3.5s -> ceil((10_000 - 3_500)/1000) = 7s.
    const third = await limiter.consume("travel:view:hash1", 2, 10);
    assert.deepEqual(third, { allowed: false, remaining: 0, retryAfterSeconds: 7 });

    // Still inside window at t=9.9s -> retryAfterSeconds = 1.
    advanceMs(6_400);
    const fourth = await limiter.consume("travel:view:hash1", 2, 10);
    assert.deepEqual(fourth, { allowed: false, remaining: 0, retryAfterSeconds: 1 });

    // At t=10.0s window expires cleanly and counter resets.
    advanceMs(100);
    const reset = await limiter.consume("travel:view:hash1", 2, 10);
    assert.deepEqual(reset, { allowed: true, remaining: 1, retryAfterSeconds: 0 });
  });

  it("evicts oldest windows when bounded maxEntries capacity is exceeded", async () => {
    const { clock } = createMutableClock();
    const limiter = createMemoryRateLimiter(clock, 4);

    assert.equal((await limiter.consume("oldest", 1, 3600)).allowed, true);
    assert.equal((await limiter.consume("oldest", 1, 3600)).allowed, false);

    await limiter.consume("k1", 1, 3600);
    await limiter.consume("k2", 1, 3600);
    await limiter.consume("k3", 1, 3600);
    await limiter.consume("k4", 1, 3600);

    // "oldest" was evicted while "k4" remains tracked.
    assert.equal((await limiter.consume("oldest", 1, 3600)).allowed, true);
    assert.equal((await limiter.consume("k4", 1, 3600)).allowed, false);
  });
});

describe("visitor IP HMAC & secret validation", () => {
  const secretA = "00112233445566778899aabbccddeeff";
  const secretB = "ffeeddccbbaa99887766554433221100";

  it("rejects empty, short, odd-length, and non-hex secrets fail-fast", () => {
    for (const badSecret of ["", "abcd", "a".repeat(31), "a".repeat(33), "g".repeat(32)]) {
      assert.throws(() => assertValidHmacSecretHex(badSecret));
      assert.throws(() => createVisitorHash("203.0.113.5", badSecret));
    }

    assert.throws(() =>
      createTravelApp({
        config: {
          corsOrigins: ["https://aparajeyo.com"],
          viewHmacSecretHex: "too-short",
        },
        geo: loadGeoDirectory(),
        repo: createInMemoryTravelRepository([]),
        cache: createMemoryTravelCache(),
        signer: createImgproxySigner({
          baseUrl: "https://img.aparajeyo.com",
          keyHex: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
          saltHex: "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f",
          bucket: "travel-media",
        }),
        clock: { now: () => new Date() },
        rateLimiter: createMemoryRateLimiter(),
      }),
    );
  });

  it("hashes deterministically via HMAC-SHA256 without retaining the raw IP", () => {
    const rawIp = "203.0.113.42";
    const h1 = createVisitorHash(rawIp, secretA);
    const h2 = createVisitorHash(rawIp, secretA);
    const hOtherIp = createVisitorHash("203.0.113.43", secretA);
    const hOtherSecret = createVisitorHash(rawIp, secretB);

    assert.equal(h1, h2);
    assert.match(h1, /^[0-9a-f]{64}$/);
    assert.notEqual(h1, hOtherIp);
    assert.notEqual(h1, hOtherSecret);
    assert.equal(h1.includes(rawIp), false);
    assert.equal(h1.includes("113"), false);
  });

  it("extracts x-forwarded-for first hop, x-real-ip, and safe fallback", () => {
    const h1 = new Headers({ "x-forwarded-for": "198.51.100.9, 10.0.0.1" });
    assert.equal(extractClientIp(h1), "198.51.100.9");

    const h2 = new Headers({ "x-real-ip": " 198.51.100.12 " });
    assert.equal(extractClientIp(h2), "198.51.100.12");

    const h3 = new Headers({ "x-forwarded-for": " , 10.0.0.1" });
    assert.equal(extractClientIp(h3), "0.0.0.0");
  });

  it("formats UTC hour buckets deterministically", () => {
    assert.equal(
      formatHourBucket(new Date("2026-12-01T09:59:59.000Z")),
      "2026-12-01T09",
    );
    assert.throws(() => formatHourBucket(new Date("invalid")), RangeError);
  });
});
