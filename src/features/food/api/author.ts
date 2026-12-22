// What the routes of guests' own content share: who the author is (ADR-F11), what one reader may keep of an
// answer (ADR-F14), and how an attempt is counted.
import { createHash } from "node:crypto";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { REVIEWER_TOKEN } from "../contract/schemas";
import type { Config } from "./config";
import { communityErrorBody } from "./errors";
import type { RateDecision, RateLimiter } from "./ratelimit";
import { requestIp } from "./request";
import { reviewerHash } from "./reviewer";

/** The author's hash of a well-formed token, or null. ip: null, because an author is never recognized by an IP address. */
export const authorHashOf = (secretHex: string, token: string | undefined): string | null =>
  token !== undefined && REVIEWER_TOKEN.test(token) ? reviewerHash(secretHex, { token, ip: null }) : null;

/** For every write: the token is the only proof of authorship, so there is no write without one. */
export const requireAuthor = (secretHex: string) =>
  createMiddleware<{ Variables: { authorHash: string } }>(async (c, next) => {
    const authorHash = authorHashOf(secretHex, c.req.header("x-author-token"));
    if (authorHash === null) return c.json(communityErrorBody("AUTHOR_TOKEN_REQUIRED"), 400);
    c.set("authorHash", authorHash);
    await next();
  });

/**
 * What one reader gets is not for another (ADR-F14), not even a 404. The ETag covers the author as well
 * as the body, so a browser that changes its token never revalidates the old token's answer.
 */
export const privateRead = createMiddleware<{ Variables: { authorHash: string | null } }>(async (c, next) => {
  await next();
  c.header("Cache-Control", "private, no-cache");
  c.header("Vary", "Origin, X-Author-Token");
  if (c.res.status !== 200) return;
  const hash = createHash("sha256").update(`${c.get("authorHash") ?? ""}\n`).update(await c.res.clone().text());
  c.header("ETag", `W/"${hash.digest("base64url")}"`);
});

/** One window of an action's limits. */
export interface AttemptWindow {
  name: string;
  seconds: number;
  perToken: number;
  perIp: number;
}

export const TEN_MINUTES = { name: "10m", seconds: 600 };
export const ONE_DAY = { name: "1d", seconds: 86_400 };

/**
 * Counts one attempt, window by window, and stops at the first that is full: what the 10 minutes refuse
 * does not use up the day, and what the token's limit refuses does not use up its network's.
 */
export async function takeAttempt(
  c: Context,
  { rateLimiter, reviews }: { rateLimiter: RateLimiter; reviews: Config["reviews"] },
  action: string,
  windows: readonly AttemptWindow[],
  authorHash: string,
): Promise<RateDecision> {
  const ipHash = reviewerHash(reviews.hashSecretHex, { ip: requestIp(c, reviews.clientIpHeader) });
  for (const { name, seconds: windowSeconds, perToken, perIp } of windows) {
    const key = `${action}:${name}`;
    for (const rule of [
      { key: `${key}:token:${authorHash}`, limit: perToken, windowSeconds },
      { key: `${key}:ip:${ipHash}`, limit: perIp, windowSeconds },
    ]) {
      const decision = await rateLimiter.hit([rule]);
      if (!decision.allowed) return decision;
    }
  }
  return { allowed: true };
}
