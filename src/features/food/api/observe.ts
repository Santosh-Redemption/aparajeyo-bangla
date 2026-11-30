// Measures every request under /api/v1.
import { createMiddleware } from "hono/factory";
import type { Metrics } from "./metrics";

/** A route's label. A path that no route serves is "other", so labels stay few. */
function routeLabel(path: string): "pins" | "detail" | "health" | "other" {
  if (path === "/api/v1/pins") return "pins";
  if (/^\/api\/v1\/pins\/food\/[^/]+$/.test(path)) return "detail";
  if (path === "/api/v1/food/health") return "health";
  return "other";
}

export function observeRequests(metrics: Metrics) {
  return createMiddleware(async (c, next) => {
    const started = performance.now();
    await next();
    const route = routeLabel(c.req.path);
    metrics.observeDuration(route, (performance.now() - started) / 1000);
    // The status as sent: an error has become its response, and a revalidation its 304.
    metrics.increment("food_api_responses_total", { route, status: String(c.res.status) });
  });
}
