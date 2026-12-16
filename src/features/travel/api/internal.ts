import { createHash, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import type { TravelCache } from "./cache";
import { errorBody } from "./errors";

export interface TravelInternalAppDeps {
  readonly cache: Pick<TravelCache, "bumpEpoch">;
  readonly internalToken: string;
}

const MIN_INTERNAL_TOKEN_LENGTH = 32;

function sha256Digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Validates that the internal bearer token is configured and meets minimum length.
 */
export function assertValidInternalToken(token: string): string {
  const trimmed = token.trim();
  if (trimmed.length < MIN_INTERNAL_TOKEN_LENGTH) {
    throw new Error(
      `TRAVEL_INTERNAL_TOKEN must be at least ${MIN_INTERNAL_TOKEN_LENGTH} characters`,
    );
  }
  return trimmed;
}

/**
 * Creates the private `:8005` internal Hono listener for Directus Flow / worker
 * epoch invalidation and internal health checks.
 */
export function createTravelInternalApp(deps: TravelInternalAppDeps) {
  const token = assertValidInternalToken(deps.internalToken);
  const expectedHeaderDigest = sha256Digest(`Bearer ${token}`);

  return new Hono()
    .get("/internal/v1/health", (c) => {
      c.header("Cache-Control", "no-store");
      return c.json({ status: "ok", overlay: "travel" }, 200);
    })
    .post("/internal/v1/cache/invalidate", async (c) => {
      c.header("Cache-Control", "no-store");
      const providedHeader = c.req.header("authorization") ?? "";
      const isAuthorized = timingSafeEqual(
        sha256Digest(providedHeader),
        expectedHeaderDigest,
      );

      if (!isAuthorized) {
        return c.json(
          errorBody("INVALID_QUERY", "Unauthorized internal request."),
          401,
        );
      }

      const epoch = await deps.cache.bumpEpoch();
      return c.json({ invalidated: true, epoch }, 200);
    })
    .notFound((c) => {
      c.header("Cache-Control", "no-store");
      return c.json(errorBody("NOT_FOUND"), 404);
    })
    .onError((err, c) => {
      console.error("[travel-internal] unhandled internal error", {
        method: c.req.method,
        path: c.req.path,
        err,
      });
      c.header("Cache-Control", "no-store");
      return c.json(errorBody("INTERNAL_ERROR"), 500);
    });
}

export type TravelInternalApp = ReturnType<typeof createTravelInternalApp>;

