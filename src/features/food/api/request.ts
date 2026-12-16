// What the write routes share: who sends the request, and the answer when they send too many.
import type { Context } from "hono";
import { getConnInfo } from "hono/bun";
import { errorBody } from "./errors";
import { clientIp } from "./reviewer";

/** The socket address under Bun.serve; null where there is no socket (app.request in tests). */
function socketIp(c: Context): string | null {
  try {
    return getConnInfo(c).remote.address ?? null;
  } catch {
    return null;
  }
}

export const requestIp = (c: Context, trustedHeader: string | null): string | null =>
  clientIp(c.req.raw.headers, socketIp(c), trustedHeader);

export function rateLimited(c: Context, retryAfterSeconds: number) {
  c.header("Retry-After", String(retryAfterSeconds));
  return c.json(errorBody("RATE_LIMITED"), 429);
}
