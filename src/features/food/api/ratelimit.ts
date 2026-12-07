// S3: fixed-window rate limits for review submissions and view beacons, and the view dedupe windows.
// Windows live in Valkey, so they hold across API instances. While Valkey cannot be reached, each process keeps its own windows instead of letting
// everything through. Keys are HMACs (reviewer.ts): no raw IP or token reaches Valkey.
import type { Clock } from "./clock";
import type { ValkeyCache } from "./valkey";

export interface RateRule {
  /** A stable, non-identifying key, e.g. "ip:<hmac>". */
  key: string;
  /** The Valkey namespace: food:<namespace>:<key>. "ratelimit" unless given. */
  namespace?: "ratelimit" | "view";
  limit: number;
  windowSeconds: number;
}

export type RateDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * The most in-process windows kept. When full, expired windows are swept, then the oldest are dropped
 * until half are left: those keys start over. This bounds memory and keeps the sweeps rare while Valkey
 * is down.
 */
const LOCAL_MAX = 10_000;

export function createRateLimiter(deps: { cache: Pick<ValkeyCache, "countHit">; clock: Clock }) {
  const local = new Map<string, { count: number; resetAt: number }>();

  function localHit(key: string, windowSeconds: number) {
    const now = deps.clock.now();
    let window = local.get(key);
    if (window === undefined || window.resetAt <= now) {
      if (local.size >= LOCAL_MAX) {
        for (const [k, w] of local) if (w.resetAt <= now) local.delete(k);
        // A Map iterates in insertion order: the oldest windows come first.
        for (const k of local.keys()) {
          if (local.size <= LOCAL_MAX / 2) break;
          local.delete(k);
        }
      }
      window = { count: 0, resetAt: now + windowSeconds * 1000 };
      local.delete(key); // a window that starts over moves to the end, with the newest
      local.set(key, window);
    }
    window.count += 1;
    return { count: window.count, secondsLeft: Math.ceil((window.resetAt - now) / 1000) };
  }

  return {
    /** Counts one hit against every rule; denied when any rule is over its limit. */
    async hit(rules: readonly RateRule[]): Promise<RateDecision> {
      let retryAfterSeconds = 0;
      for (const rule of rules) {
        const key = `food:${rule.namespace ?? "ratelimit"}:${rule.key}`;
        const { count, secondsLeft } =
          (await deps.cache.countHit(key, rule.windowSeconds)) ?? localHit(key, rule.windowSeconds);
        if (count > rule.limit) retryAfterSeconds = Math.max(retryAfterSeconds, secondsLeft, 1);
      }
      return retryAfterSeconds > 0 ? { allowed: false, retryAfterSeconds } : { allowed: true };
    },
  };
}

export type RateLimiter = ReturnType<typeof createRateLimiter>;
