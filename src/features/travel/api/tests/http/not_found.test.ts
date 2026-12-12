import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApiErrorResponseSchema } from "../../../contract/schemas";
import { createTravelApp } from "../../app";
import { createMemoryTravelCache } from "../../cache";
import { systemClock } from "../../clock";
import { loadGeoDirectory } from "../../geo";
import { createImgproxySigner } from "../../imgproxy";
import { createMemoryRateLimiter } from "../../ratelimit";
import { createInMemoryTravelRepository } from "../support/memory_repo";

const GEO = loadGeoDirectory();

const SIGNER = createImgproxySigner({
  baseUrl: "https://img.aparajeyo.com",
  keyHex: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  saltHex: "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f",
  bucket: "travel-media",
});

describe("404 NOT_FOUND hardening", () => {
  const app = createTravelApp({
    config: {
      corsOrigins: ["https://aparajeyo.com"],
      viewHmacSecretHex: "404142434445464748494a4b4c4d4e4f",
    },
    geo: GEO,
    repo: createInMemoryTravelRepository([], "2026-12-01"),
    cache: createMemoryTravelCache(),
    signer: SIGNER,
    clock: systemClock,
    rateLimiter: createMemoryRateLimiter(systemClock),
  });

  const methods: readonly ("GET" | "POST" | "DELETE")[] = ["GET", "POST", "DELETE"];
  const unknownPaths = ["/api/v1/unknown", "/api/v1/pins/unknown", "/random"];

  for (const method of methods) {
    for (const path of unknownPaths) {
      it(`${method} ${path} returns 404 NOT_FOUND with Cache-Control: no-store`, async () => {
        const res = await app.request(path, { method });
        assert.equal(res.status, 404);
        assert.equal(res.headers.get("Cache-Control"), "no-store");
        const parsed = ApiErrorResponseSchema.parse(await res.json());
        assert.deepEqual(parsed, {
          error: {
            code: "NOT_FOUND",
            message: "Route not found.",
          },
        });
      });
    }
  }

  it("rejects unsupported HTTP methods on existing /api/v1/pins route with 404 NOT_FOUND", async () => {
    for (const method of ["POST", "DELETE"] as const) {
      const res = await app.request("/api/v1/pins?overlay=travel", { method });
      assert.equal(res.status, 404);
      assert.equal(res.headers.get("Cache-Control"), "no-store");
      assert.equal(
        ApiErrorResponseSchema.parse(await res.json()).error.code,
        "NOT_FOUND",
      );
    }
  });
});
