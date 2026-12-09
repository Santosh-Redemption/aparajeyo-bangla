// The chatbot's client for the Valkey it shares with Food (ADR-0003): only `chat:*` keys, every one
// with a TTL. A failed command yields undefined, so callers fall back instead of failing closed.
import Redis from "ioredis";

export interface ChatKv {
  /**
   * Counts one hit in a fixed window that the first hit starts. Returns the count and the seconds
   * left, or undefined when Valkey cannot be reached.
   */
  countHit(key: string, windowSeconds: number): Promise<{ count: number; secondsLeft: number } | undefined>;
  /** A stored string; null on a miss, undefined when Valkey cannot be reached. */
  getText(key: string): Promise<string | null | undefined>;
  /** Stores a string for `ttlSeconds`. False when Valkey cannot be reached. */
  setText(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  close(): void;
}

/** A ChatKv that is never reachable: with no VALKEY_URL, callers use their in-memory fallbacks. */
export const offlineKv: ChatKv = {
  countHit: async () => undefined,
  getText: async () => undefined,
  setText: async () => false,
  close() {},
};

export function createValkey(url: string): ChatKv {
  const redis = new Redis(url.replace(/^valkey:\/\//i, "redis://"), {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 1000,
    commandTimeout: 500,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5000),
  });
  // Failures surface as undefined results (callers log their fallback); never as unhandled events.
  redis.on("error", () => {});
  let connecting: Promise<void> | undefined;

  /** Food shares this instance: a key outside chat:* is a bug, never sent. */
  function own(key: string): string {
    if (!key.startsWith("chat:")) throw new Error(`Valkey key outside chat:*: ${key}`);
    return key;
  }

  async function attempt<T>(command: () => Promise<T>): Promise<T | undefined> {
    try {
      if (redis.status === "wait") connecting = redis.connect().finally(() => (connecting = undefined));
      await connecting;
      return await command();
    } catch {
      return undefined;
    }
  }

  return {
    async countHit(key, windowSeconds) {
      own(key);
      const replies = await attempt(() => redis.multi().incr(key).expire(key, windowSeconds, "NX").ttl(key).exec());
      const count = replies?.[0]?.[1];
      const ttl = replies?.[2]?.[1];
      if (typeof count !== "number" || typeof ttl !== "number") return undefined;
      return { count, secondsLeft: ttl > 0 ? ttl : windowSeconds };
    },
    async getText(key) {
      return attempt(() => redis.get(own(key)));
    },
    async setText(key, value, ttlSeconds) {
      return (await attempt(() => redis.set(own(key), value, "EX", ttlSeconds))) === "OK";
    },
    close() {
      redis.disconnect();
    },
  };
}
