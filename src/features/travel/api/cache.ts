import { createHash } from "node:crypto";
import { type Clock, systemClock } from "./clock";
import type {
  ParsedTravelPinsQuery,
  ParsedTravelSearchQuery,
} from "./validation";

/** Backing cache seam shared between Phase 1 in-memory cache and Phase 2 Valkey adapter. */
export interface TravelCache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  getEpoch(): Promise<number>;
  bumpEpoch(): Promise<number>;
}

interface MemoryEntry {
  readonly value: string;
  readonly expiresAtMs: number;
}

/** Deterministic in-memory cache for Phase 1 local unit/HTTP tests. */
export function createMemoryTravelCache(clock: Clock = systemClock): TravelCache {
  const entries = new Map<string, MemoryEntry>();
  let epoch = 0;

  return {
    async get(key: string): Promise<string | null> {
      const entry = entries.get(key);
      if (!entry) return null;
      if (clock.now().getTime() >= entry.expiresAtMs) {
        entries.delete(key);
        return null;
      }
      return entry.value;
    },

    async set(key: string, value: string, ttlSeconds: number): Promise<void> {
      if (ttlSeconds <= 0) {
        entries.delete(key);
        return;
      }
      entries.set(key, {
        value,
        expiresAtMs: clock.now().getTime() + ttlSeconds * 1000,
      });
    },

    async getEpoch(): Promise<number> {
      return epoch;
    },

    async bumpEpoch(): Promise<number> {
      epoch += 1;
      return epoch;
    },
  };
}

function scopeCacheSegment(query: ParsedTravelPinsQuery): string {
  if (query.scope.kind === "national") return "featured";
  if (query.scope.kind === "district") return `d:${query.scope.districtId}`;
  return query.scope.snapped.tileKey;
}

/** Builds bounded canonical Valkey/memory cache keys for `/api/v1/pins?overlay=travel`. */
export function buildPinsCacheKey(parts: {
  readonly datasetVersion: string;
  readonly epoch: number;
  readonly query: ParsedTravelPinsQuery;
}): string {
  const filterPayload = JSON.stringify({
    categories: parts.query.categories,
    seasons: parts.query.seasons,
    hasVideo: parts.query.hasVideo === true,
    sort: parts.query.sort,
    limit: parts.query.limit ?? null,
  });
  const filterDigest = createHash("sha256")
    .update(filterPayload)
    .digest("hex")
    .slice(0, 16);

  return `travel:v1:${parts.datasetVersion}:${parts.epoch}:pins:${scopeCacheSegment(parts.query)}:${filterDigest}`;
}

/** Builds the canonical cache key for `GET /api/v1/pins/travel/:id`. */
export function buildDetailCacheKey(parts: {
  readonly datasetVersion: string;
  readonly epoch: number;
  readonly id: string;
}): string {
  return `travel:v1:${parts.datasetVersion}:${parts.epoch}:detail:${parts.id}`;
}

/** Builds bounded canonical cache keys for `GET /api/v1/travel/search`. */
export function buildSearchCacheKey(parts: {
  readonly datasetVersion: string;
  readonly epoch: number;
  readonly query: ParsedTravelSearchQuery;
}): string {
  const payload = JSON.stringify({
    q: parts.query.q,
    districtId: parts.query.districtId,
    upazilaId: parts.query.upazilaId,
    categories: parts.query.categories,
    seasons: parts.query.seasons,
    sort: parts.query.sort,
    limit: parts.query.limit,
  });
  const digest = createHash("sha256")
    .update(payload)
    .digest("hex")
    .slice(0, 16);

  return `travel:v1:${parts.datasetVersion}:${parts.epoch}:search:${digest}`;
}

/** Computes an HTTP weak ETag (`W/"..."`) over a serialized response body. */
export function computeWeakEtag(body: string): string {
  const digest = createHash("sha256").update(body, "utf8").digest("hex").slice(0, 32);
  return `W/"${digest}"`;
}

function stripWeakPrefix(entityTag: string): string {
  return entityTag.startsWith("W/") ? entityTag.slice(2) : entityTag;
}

/**
 * Evaluates RFC 9110 §13.1.2 `If-None-Match` using weak ETag comparison (for GET/HEAD).
 */
export function matchesIfNoneMatch(
  headerValue: string | undefined,
  etag: string,
): boolean {
  if (headerValue === undefined) return false;
  const trimmed = headerValue.trim();
  if (trimmed === "") return false;
  if (trimmed === "*") return true;

  const targetOpaque = stripWeakPrefix(etag);
  const candidateMatches = trimmed.match(/(?:W\/)?"[^"]*"/g);
  if (!candidateMatches) return false;

  return candidateMatches.some((candidate) => stripWeakPrefix(candidate) === targetOpaque);
}
