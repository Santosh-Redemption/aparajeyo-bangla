// Cache keys, TTLs and invalidation: Guide Appendix C.
import crypto from "node:crypto";
import Redis from "ioredis";
import type { z } from "zod";
import type { Clock } from "./clock";
import type { Logger } from "./logger";
import type { Metrics } from "./metrics";
import type { FoodSearchEcho } from "../types";
import type { PinFilters, PinScope } from "./repository";

const EPOCH_KEY = "food:epoch";
const EPOCH_MEMO_MS = 5000;

export type ValkeyOperation = "connect" | "get" | "set" | "incr" | "parse";

export function filterHash(filters: PinFilters): string {
  const canonical = JSON.stringify({
    categories: [...new Set(filters.category ?? [])].sort(),
    has_video: filters.has_video ?? null,
    // Only when set, so that every key cached before v0.4 stays what it was (and warm_parity holds).
    ...(filters.sort !== undefined && filters.sort !== "default" ? { sort: filters.sort } : {}),
    ...(filters.limit !== undefined ? { limit: filters.limit } : {}),
  });
  return crypto.createHash("sha1").update(canonical).digest("hex").slice(0, 12);
}

/** `featured` | `d:{ADM2}` | `t:12:{x0}-{x1}:{y0}-{y1}` */
function scopeSegment(scope: PinScope): string {
  if (scope.kind === "district") return `d:${scope.id}`;
  if (scope.kind === "featured") return "featured";
  const { x0, x1, y0, y1 } = scope.tiles;
  return `t:12:${x0}-${x1}:${y0}-${y1}`;
}

export function pinsKey(parts: {
  datasetVersion: string;
  epoch: number;
  scope: PinScope;
  filterHash: string;
}): string {
  return `food:v2:pins:${parts.datasetVersion}:${parts.epoch}:${scopeSegment(parts.scope)}:${parts.filterHash}`;
}

/**
 * A search (contract v0.5): its own namespace, so it never meets a pins key. The hash covers the whole
 * normalized request, the echo, so the raw q never appears in a key.
 */
export function searchKey(parts: { datasetVersion: string; epoch: number; query: FoodSearchEcho }): string {
  const { q, district_id, upazila_id, category, cuisine, sort, limit } = parts.query;
  const canonical = JSON.stringify([q, district_id, upazila_id, category, cuisine, sort, limit]);
  const hash = crypto.createHash("sha1").update(canonical).digest("hex").slice(0, 16);
  return `food:v2:search:${parts.datasetVersion}:${parts.epoch}:${hash}`;
}

export const detailKey = (epoch: number, id: string) => `food:v2:detail:${epoch}:${id}`;
export const reviewsKey = (epoch: number, id: string, page: { limit: number; offset: number }) =>
  `food:v2:reviews:${epoch}:${id}:${page.limit}:${page.offset}`;

export function createValkeyCache(url: string, deps: { logger: Logger; metrics: Metrics; clock: Clock }) {
  const redis = new Redis(url.replace(/^valkey:\/\//i, "redis://"), {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 1000,
    commandTimeout: 500,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5000),
  });

  function report(op: ValkeyOperation, err: unknown): void {
    deps.metrics.valkeyError(op);
    deps.logger.warn({ err, op }, "valkey error");
  }

  redis.on("error", (err) => report("connect", err));
  let connecting: Promise<void> | undefined;

  async function ready(): Promise<void> {
    if (redis.status === "wait") connecting = redis.connect().finally(() => (connecting = undefined));
    await connecting;
  }

  /** Runs one command. A failure is reported and yields undefined, so the caller can fall back. */
  async function attempt<T>(op: ValkeyOperation, command: () => Promise<T>): Promise<T | undefined> {
    try {
      await ready();
      return await command();
    } catch (err) {
      report(op, err);
      return undefined;
    }
  }

  /**
   * A stored entry was validated by `schema` when it was written, under a versioned key that only this
   * service writes. Reading it again costs about a quarter of a warm featured hit (perf/PROFILE.md),
   * so a hit checks only that the text is a JSON object.
   */
  function readEntry<T extends z.ZodType>(key: string, raw: string): { value: z.output<T> } | null {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch (err) {
      return unreadable(key, err);
    }
    if (typeof value === "object" && value !== null) return { value: value as z.output<T> };
    return unreadable(key, new TypeError("a cache entry is not an object"));
  }

  function unreadable(key: string, err: unknown): null {
    deps.metrics.valkeyError("parse");
    deps.logger.warn({ err, key }, "unreadable cache entry");
    return null;
  }

  type Cached<V> = Promise<{ value: V; hit: boolean }>;

  /**
   * Always returns `schema.parse` output, so a hit and a miss serialize identically. A null is not stored,
   * and only a producer that can yield null makes the value nullable.
   */
  function cached<T extends z.ZodType>(
    key: string,
    ttlSeconds: number,
    schema: T,
    produce: () => Promise<NonNullable<unknown>>,
  ): Cached<z.output<T>>;
  function cached<T extends z.ZodType>(
    key: string,
    ttlSeconds: number,
    schema: T,
    produce: () => Promise<unknown>,
  ): Cached<z.output<T> | null>;
  async function cached<T extends z.ZodType>(
    key: string,
    ttlSeconds: number,
    schema: T,
    produce: () => Promise<unknown>,
  ): Cached<z.output<T> | null> {
    const raw = await attempt("get", () => redis.get(key));
    const stored = typeof raw === "string" ? readEntry<T>(key, raw) : null;
    if (stored) return { value: stored.value, hit: true };

    const produced = await produce();
    if (produced === null) return { value: null, hit: false };
    const value = schema.parse(produced);
    await attempt("set", () => redis.set(key, JSON.stringify(value), "EX", ttlSeconds));
    return { value, hit: false };
  }

  let memo: { epoch: number; readAt: number } | null = null;

  /**
   * Counts one hit in a fixed window: the first hit starts the window's expiry. Returns the count and
   * the seconds left, or undefined when Valkey cannot be reached (the caller falls back).
   */
  async function countHit(key: string, windowSeconds: number) {
    const replies = await attempt("incr", () =>
      redis.multi().incr(key).expire(key, windowSeconds, "NX").ttl(key).exec());
    const count = replies?.[0]?.[1];
    const ttl = replies?.[2]?.[1];
    if (typeof count !== "number" || typeof ttl !== "number") return undefined;
    return { count, secondsLeft: ttl > 0 ? ttl : windowSeconds };
  }

  return {
    cached,
    countHit,

    /** A raw string entry (TextStore, moderation.ts). A miss and a failure both yield undefined. */
    async getText(key: string): Promise<string | undefined> {
      return (await attempt("get", () => redis.get(key))) ?? undefined;
    },

    /** Stores a raw string for `ttlSeconds`. A failure is reported, never thrown. */
    async setText(key: string, value: string, ttlSeconds: number): Promise<void> {
      await attempt("set", () => redis.set(key, value, "EX", ttlSeconds));
    },

    /** Memoized in process for at most 5 s: the server-side staleness bound after a bump. */
    async epoch(): Promise<number> {
      const now = deps.clock.now();
      if (memo && now - memo.readAt < EPOCH_MEMO_MS) return memo.epoch;
      const raw = await attempt("get", () => redis.get(EPOCH_KEY));
      if (raw !== undefined) memo = { epoch: Number(raw ?? 0), readAt: now };
      return memo?.epoch ?? 0;
    },

    /** The stored epoch, bypassing the memo, or null when Valkey cannot be read. */
    async readEpoch(): Promise<number | null> {
      const raw = await attempt("get", () => redis.get(EPOCH_KEY));
      return raw === undefined ? null : Number(raw ?? 0);
    },

    /**
     * Returns the new epoch. Throws on failure: a writer must know that its change was not published.
     * This process sees the new epoch at once (a guest sees their own review); others within 5 s.
     */
    async bumpEpoch(reason: string): Promise<number> {
      try {
        await ready();
        const epoch = await redis.incr(EPOCH_KEY);
        memo = { epoch, readAt: deps.clock.now() };
        return epoch;
      } catch (err) {
        report("incr", new Error(`epoch bump failed (${reason})`, { cause: err }));
        throw err;
      }
    },

    close(): void {
      redis.disconnect();
    },
  };
}

export type ValkeyCache = ReturnType<typeof createValkeyCache>;
