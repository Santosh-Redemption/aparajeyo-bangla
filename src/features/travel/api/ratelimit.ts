import { createHmac } from "node:crypto";
import { type Clock, systemClock } from "./clock";

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterSeconds: number;
}

/** Rate limiter seam for view beacons (and future review endpoints). */
export interface TravelRateLimiter {
  consume(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<RateLimitDecision>;
}

const DEFAULT_MAX_WINDOWS = 10_000;
const HEX_SECRET_RE = /^[0-9a-f]{32,}$/i;

/** Validates the visitor HMAC secret eagerly so missing/weak secrets fail fast at boot. */
export function assertValidHmacSecretHex(hmacSecretHex: string): Buffer {
  if (!HEX_SECRET_RE.test(hmacSecretHex) || hmacSecretHex.length % 2 !== 0) {
    throw new Error(
      "viewHmacSecretHex must be an even-length hex string of at least 32 characters (16 bytes)",
    );
  }
  return Buffer.from(hmacSecretHex, "hex");
}

/**
 * Computes a keyed HMAC-SHA256 digest of the client IP so raw IPs never enter
 * memory windows, caches, logs, or databases.
 */
export function createVisitorHash(
  rawIp: string,
  hmacSecretHex: string,
): string {
  const secretBytes = assertValidHmacSecretHex(hmacSecretHex);
  return createHmac("sha256", secretBytes).update(rawIp, "utf8").digest("hex");
}

/** Extracts the client IP from proxy headers safely with an anonymous fallback. */
export function extractClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded !== null) {
    const firstHop = forwarded.split(",")[0]?.trim() ?? "";
    if (firstHop.length > 0) return firstHop;
  }
  const realIp = headers.get("x-real-ip")?.trim() ?? "";
  if (realIp.length > 0) return realIp;
  return "0.0.0.0";
}

/** Formats a UTC hour bucket (`YYYY-MM-DDTHH`) for 1-view-per-hour deduplication. */
export function formatHourBucket(date: Date): string {
  const ms = date.getTime();
  if (!Number.isFinite(ms)) {
    throw new RangeError("Invalid Date provided to formatHourBucket");
  }
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hour = String(date.getUTCHours()).padStart(2, "0");
  return `${year}-${month}-${day}T${hour}`;
}

/** Bounded fixed-window in-memory rate limiter for Phase 1. */
export function createMemoryRateLimiter(
  clock: Clock = systemClock,
  maxEntries: number = DEFAULT_MAX_WINDOWS,
): TravelRateLimiter {
  const windows = new Map<string, { count: number; resetAtMs: number }>();

  return {
    async consume(
      key: string,
      limit: number,
      windowSeconds: number,
    ): Promise<RateLimitDecision> {
      if (!Number.isInteger(limit) || limit < 1) {
        throw new RangeError("Rate limit must be an integer >= 1");
      }
      if (!Number.isInteger(windowSeconds) || windowSeconds < 1) {
        throw new RangeError("Rate limit windowSeconds must be an integer >= 1");
      }

      const nowMs = clock.now().getTime();
      let entry = windows.get(key);

      if (entry === undefined || nowMs >= entry.resetAtMs) {
        if (windows.size >= maxEntries) {
          for (const [existingKey, existingWindow] of windows) {
            if (nowMs >= existingWindow.resetAtMs) {
              windows.delete(existingKey);
            }
          }
          for (const existingKey of windows.keys()) {
            if (windows.size <= Math.floor(maxEntries / 2)) break;
            windows.delete(existingKey);
          }
        }
        entry = { count: 0, resetAtMs: nowMs + windowSeconds * 1000 };
        windows.delete(key);
        windows.set(key, entry);
      }

      entry.count += 1;

      if (entry.count > limit) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((entry.resetAtMs - nowMs) / 1000),
        );
        return { allowed: false, remaining: 0, retryAfterSeconds };
      }

      return {
        allowed: true,
        remaining: Math.max(0, limit - entry.count),
        retryAfterSeconds: 0,
      };
    },
  };
}
