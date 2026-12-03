// S3: fixed-window rate limits for review submissions. Windows live in Valkey, so they hold across API
// instances. While Valkey cannot be reached, each process keeps its own windows instead of letting
// everything through. Keys are HMACs (reviewer.ts): no raw IP or token reaches Valkey.
import type { Clock } from "./clock";
import type { ValkeyCache } from "./valkey";

export interface RateRule {
  /** A stable, non-identifying key, e.g. "ip:<hmac>". */
  key: string;
  limit: number;
  windowSeconds: number;
}

export type RateDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** Past this many in-process windows, expired ones are swept before a new one is added. */
const LOCAL_SWEEP_AT = 10_000;

export function createRateLimiter(deps: { cache: Pick<ValkeyCache, "countHit">; clock: Clock }) {
  const local = new Map<string, { count: number; resetAt: number }>();

  function localHit(key: string, windowSeconds: number) {
    const now = deps.clock.now();
    let window = local.get(key);
    if (window === undefined || window.resetAt <= now) {
      if (local.size >= LOCAL_SWEEP_AT) {
        for (const [k, w] of local) if (w.resetAt <= now) local.delete(k);
      }
      window = { count: 0, resetAt: now + windowSeconds * 1000 };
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
        const key = `food:ratelimit:${rule.key}`;
        const { count, secondsLeft } =
          (await deps.cache.countHit(key, rule.windowSeconds)) ?? localHit(key, rule.windowSeconds);
        if (count > rule.limit) retryAfterSeconds = Math.max(retryAfterSeconds, secondsLeft, 1);
      }
      return retryAfterSeconds > 0 ? { allowed: false, retryAfterSeconds } : { allowed: true };
    },
  };
}

export type RateLimiter = ReturnType<typeof createRateLimiter>;
