// Cache keys, TTLs and invalidation: Guide Appendix C.
import crypto from "node:crypto";
import Redis from "ioredis";
import type { z } from "zod";
import type { Clock } from "./clock";
import type { Logger } from "./logger";
import type { Metrics } from "./metrics";
import type { CommunityMenusMode, FoodSearchEcho } from "../types";
import type { PinFilters, PinScope } from "./repository";

const EPOCH_KEY = "food:epoch";
/** v0.9 (spec §9.4): the epoch of community dish prices alone, so that a guest's price never empties the other caches. */
const COMMUNITY_MENU_EPOCH_KEY = "food:cmenu:epoch";
const EPOCH_MEMO_MS = 5000;

const OPEN_BRACE = 0x7b;
const CLOSE_BRACE = 0x7d;

/**
 * A JSON response body as the cache stores it, sent without serializing it again, and its weak ETag:
 * the one hono/etag would compute from the same bytes. `T` is the value it holds, for the route's type.
 */
export interface StoredJson<T> {
  body: Buffer;
  etag: string;
  /** Never set: carries the type of the value. */
  readonly value?: T;
}

function storedJson<T>(body: Buffer): StoredJson<T> {
  return { body, etag: `W/"${crypto.createHash("sha1").update(body).digest("hex")}"` };
}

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
 * v0.9 (spec §9.4): what a response that may hold community prices depends on besides food:epoch. The mode
 * is part of the key, so that switching it takes effect at the restart.
 */
export interface CommunityKey {
  epoch: number;
  mode: CommunityMenusMode;
}

/**
 * A search (contract v0.5): its own namespace, so it never meets a pins key. The hash covers the whole
 * normalized request, the echo, so the raw q never appears in a key.
 */
export function searchKey(parts: {
  datasetVersion: string;
  epoch: number;
  query: FoodSearchEcho;
  community?: CommunityKey;
}): string {
  const { q, district_id, upazila_id, category, cuisine, sort, limit, dish, max_price_bdt } = parts.query;
  // v0.8: the dish filters join the array only when sent, so every v0.5 key stays byte-identical.
  const { community } = parts;
  const dishes = dish === undefined && max_price_bdt === undefined && community === undefined
    ? [] : [dish ?? null, max_price_bdt ?? null];
  // v0.9: likewise only with include_community, so every v0.8 key stays byte-identical.
  const optIn = community === undefined ? [] : ["c", community.epoch, community.mode];
  const canonical = JSON.stringify([q, district_id, upazila_id, category, cuisine, sort, limit, ...dishes, ...optIn]);
  const hash = crypto.createHash("sha1").update(canonical).digest("hex").slice(0, 16);
  return `food:v2:search:${parts.datasetVersion}:${parts.epoch}:${hash}`;
}

export const detailKey = (epoch: number, id: string) => `food:v2:detail:${epoch}:${id}`;
/** v0.8 (spec §9.1): a place's menus; v0.9: with its community part, under a key of its own. */
export const menuKey = (epoch: number, id: string, community?: CommunityKey) =>
  community === undefined
    ? `food:v2:menu:${epoch}:${id}`
    : `food:v2:menu:${epoch}:c${community.epoch}:${community.mode}:${id}`;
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
   * service writes, so a hit is sent as it is stored: parsing, serializing and hashing a 2.5 MB Dhaka
   * entry again took about 27 ms of the one event loop per request (CI e2e, MODE=warm). It only checks
   * that the bytes still frame a JSON object, which catches a truncated or foreign entry.
   */
  function readEntry<T>(key: string, raw: Buffer): StoredJson<T> | null {
    if (raw.length >= 2 && raw[0] === OPEN_BRACE && raw[raw.length - 1] === CLOSE_BRACE) return storedJson(raw);
    return unreadable(key, new TypeError("a cache entry is not a JSON object"));
  }

  function unreadable(key: string, err: unknown): null {
    deps.metrics.valkeyError("parse");
    deps.logger.warn({ err, key }, "unreadable cache entry");
    return null;
  }

  type Cached<V> = Promise<{ entry: V; hit: boolean }>;

  /**
   * The JSON body of `schema.parse` output, as stored, so a hit and a miss are byte-identical. A null is
   * not stored, and only a producer that can yield null makes the entry nullable. A null key is produced
   * and not stored.
   */
  function cached<T extends z.ZodType>(
    key: string | null,
    ttlSeconds: number,
    schema: T,
    produce: () => Promise<NonNullable<unknown>>,
  ): Cached<StoredJson<z.output<T>>>;
  function cached<T extends z.ZodType>(
    key: string | null,
    ttlSeconds: number,
    schema: T,
    produce: () => Promise<unknown>,
  ): Cached<StoredJson<z.output<T>> | null>;
  function cached<T extends z.ZodType>(
    key: string | null,
    ttlSeconds: number,
    schema: T,
    produce: () => Promise<unknown>,
  ): Cached<StoredJson<z.output<T>> | null> {
    if (key === null) return lookup(null, ttlSeconds, schema, produce);
    // Requests for an entry that is being read or produced wait for that one: under load, every queued
    // request for the same pins would otherwise run its own query and write.
    let pending = inFlight.get(key);
    if (pending === undefined) {
      pending = lookup(key, ttlSeconds, schema, produce).finally(() => inFlight.delete(key));
      inFlight.set(key, pending);
    }
    return pending as Cached<StoredJson<z.output<T>> | null>;
  }

  const inFlight = new Map<string, Cached<StoredJson<unknown> | null>>();

  async function lookup<T extends z.ZodType>(
    key: string | null,
    ttlSeconds: number,
    schema: T,
    produce: () => Promise<unknown>,
  ): Cached<StoredJson<z.output<T>> | null> {
    const raw = key === null ? null : await attempt("get", () => redis.getBuffer(key));
    const stored = key !== null && raw ? readEntry<z.output<T>>(key, raw) : null;
    if (stored) return { entry: stored, hit: true };

    const produced = await produce();
    if (produced === null) return { entry: null, hit: false };
    const body = Buffer.from(JSON.stringify(schema.parse(produced)));
    if (key !== null) await attempt("set", () => redis.set(key, body, "EX", ttlSeconds));
    return { entry: storedJson(body), hit: false };
  }

  let memo: { epoch: number; readAt: number } | null = null;
  let communityMemo: { epoch: number; readAt: number } | null = null;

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

    /**
     * food:cmenu:epoch, memoized like `epoch`. Null when it cannot be read: unlike food:epoch, an old value
     * is never assumed, so that community content is then produced uncached (spec §9.4).
     */
    async communityMenuEpoch(): Promise<number | null> {
      const now = deps.clock.now();
      if (communityMemo && now - communityMemo.readAt < EPOCH_MEMO_MS) return communityMemo.epoch;
      const raw = await attempt("get", () => redis.get(COMMUNITY_MENU_EPOCH_KEY));
      if (raw === undefined) return null;
      communityMemo = { epoch: Number(raw ?? 0), readAt: now };
      return communityMemo.epoch;
    },

    /** As bumpEpoch, for community dish prices. */
    async bumpCommunityMenuEpoch(reason: string): Promise<number> {
      try {
        await ready();
        const epoch = await redis.incr(COMMUNITY_MENU_EPOCH_KEY);
        communityMemo = { epoch, readAt: deps.clock.now() };
        return epoch;
      } catch (err) {
        report("incr", new Error(`community menu epoch bump failed (${reason})`, { cause: err }));
        throw err;
      }
    },

    close(): void {
      redis.disconnect();
    },
  };
}

export type ValkeyCache = ReturnType<typeof createValkeyCache>;
