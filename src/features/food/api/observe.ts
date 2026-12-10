// Measures every request under /api/v1.
import { createMiddleware } from "hono/factory";
import type { Metrics, RouteLabel } from "./metrics";

function routeLabel(path: string): RouteLabel {
  if (path === "/api/v1/pins") return "pins";
  if (/^\/api\/v1\/pins\/food\/[^/]+$/.test(path)) return "detail";
  if (path === "/api/v1/food/search") return "search";
  if (path === "/api/v1/food/health") return "health";
  return "other";
}

export function observeRequests(metrics: Metrics) {
  return createMiddleware(async (c, next) => {
    const started = performance.now();
    await next();
    // The status as sent: an error has become its response, and a revalidation its 304.
    metrics.response(routeLabel(c.req.path), c.res.status, (performance.now() - started) / 1000);
  });
}
