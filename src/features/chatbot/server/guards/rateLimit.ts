// RateLimitPort (CONTEXT: Ports): per-visitor and per-IP fixed windows in the shared Valkey under
// chat:rl:* (ADR-0003, ADR-0007). While Valkey cannot be reached, each instance keeps its own windows
// in memory (fail open but bounded) and logs a warning.
import type { ChatKv } from "../kv/valkey";
import { consoleLogger, type Logger } from "../log";
import { hashId } from "../privacy";

export interface RateLimitSubject {
  visitorId: string;
  /** The client IP (clientIp.ts), or null when unknown: then only the Visitor ID is limited. */
  ip: string | null;
}

export type RateDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export interface RateLimitPort {
  /** Counts one request against every limit; denied when any is over. */
  hit(subject: RateLimitSubject): Promise<RateDecision>;
}

export interface RateLimits {
  perMinute: number;
  perDay: number;
}

/** ADR-0007 defaults, for each Visitor ID and each client IP. */
export const DEFAULT_RATE_LIMITS: RateLimits = { perMinute: 10, perDay: 60 };

interface Rule {
  key: string;
  limit: number;
  windowSeconds: number;
}

/**
 * The most in-memory windows kept while Valkey is down. When full, expired windows are swept, then
 * the oldest dropped until half are left (those keys start over): memory stays bounded.
 */
const LOCAL_MAX = 10_000;

export function createRateLimit(deps: {
  kv: ChatKv;
  limits?: RateLimits;
  logger?: Logger;
  now?: () => number;
  /** The salt of the hashed Visitor IDs and IPs in keys (CHAT_ID_SALT). */
  idSalt?: string;
}): RateLimitPort {
  const limits = deps.limits ?? DEFAULT_RATE_LIMITS;
  const logger = deps.logger ?? consoleLogger;
  const now = deps.now ?? Date.now;
  const local = new Map<string, { count: number; resetAt: number }>();
  let degraded = false;

  // chat:rl:{visitor|ip}:{m|d}:{hash}: no raw IP or Visitor ID reaches Valkey (ADR-0008).
  const rulesFor = (kind: "visitor" | "ip", id: string): Rule[] => {
    const hash = hashId(kind, id, deps.idSalt);
    return [
      { key: `chat:rl:${kind}:m:${hash}`, limit: limits.perMinute, windowSeconds: 60 },
      { key: `chat:rl:${kind}:d:${hash}`, limit: limits.perDay, windowSeconds: 86_400 },
    ];
  };

  function localHit(key: string, windowSeconds: number) {
    const t = now();
    let window = local.get(key);
    if (window === undefined || window.resetAt <= t) {
      if (local.size >= LOCAL_MAX) {
        for (const [k, w] of local) if (w.resetAt <= t) local.delete(k);
        for (const k of local.keys()) {
          if (local.size <= LOCAL_MAX / 2) break;
          local.delete(k); // a Map iterates oldest first
        }
      }
      window = { count: 0, resetAt: t + windowSeconds * 1000 };
      local.delete(key);
      local.set(key, window);
    }
    window.count += 1;
    return { count: window.count, secondsLeft: Math.ceil((window.resetAt - t) / 1000) };
  }

  async function count(rule: Rule) {
    const shared = await deps.kv.countHit(rule.key, rule.windowSeconds);
    if (shared) {
      degraded = false;
      return shared;
    }
    if (!degraded) {
      degraded = true;
      logger.warn("rate limit: Valkey unreachable, counting in memory on this instance");
    }
    return localHit(rule.key, rule.windowSeconds);
  }

  return {
    async hit(subject) {
      const rules = rulesFor("visitor", subject.visitorId);
      if (subject.ip) rules.push(...rulesFor("ip", subject.ip));

      let retryAfterSeconds = 0;
      for (const rule of rules) {
        const window = await count(rule);
        if (window.count > rule.limit) retryAfterSeconds = Math.max(retryAfterSeconds, window.secondsLeft, 1);
      }
      return retryAfterSeconds > 0 ? { allowed: false, retryAfterSeconds } : { allowed: true };
    },
  };
}
