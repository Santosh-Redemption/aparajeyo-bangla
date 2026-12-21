// The API's signals (Guide §10.3), recorded with the OpenTelemetry SDK. server.ts gives it the reader
// that exports them; without a reader they are recorded and never sent.
import { resourceFromAttributes } from "@opentelemetry/resources";
import { MeterProvider, type IMetricReader } from "@opentelemetry/sdk-metrics";
import type { ValkeyOperation } from "./valkey";

/** A route's label. A path that no route serves is "other", so labels stay few. */
export type RouteLabel = "pins" | "detail" | "search" | "health" | "other";

// The SDK's default buckets suit milliseconds. 0.4 s is the p95 budget (Guide §10.1).
const SECONDS_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.75, 1, 2.5, 5, 10];

export function createMetrics(readers: IMetricReader[] = []) {
  const provider = new MeterProvider({ resource: resourceFromAttributes({ "service.name": "food-api" }), readers });
  const meter = provider.getMeter("food-api");
  const durations = meter.createHistogram("food_api_request_duration_seconds", {
    unit: "s",
    advice: { explicitBucketBoundaries: SECONDS_BUCKETS },
  });
  const responses = meter.createCounter("food_api_responses_total");
  const cacheRequests = meter.createCounter("food_api_cache_requests_total");
  const valkeyErrors = meter.createCounter("food_api_valkey_errors_total");

  return {
    /** One request served, as the client received it. */
    response(route: RouteLabel, status: number, seconds: number): void {
      durations.record(seconds, { route });
      responses.add(1, { route, status: String(status) });
    },
    cacheResult(route: "pins" | "detail" | "reviews" | "search" | "menu", hit: boolean): void {
      cacheRequests.add(1, { route, result: hit ? "hit" : "miss" });
    },
    valkeyError(op: ValkeyOperation): void {
      valkeyErrors.add(1, { op });
    },
    /** Sends what has not been sent yet and stops the readers. */
    shutdown: () => provider.shutdown(),
  };
}

export type Metrics = ReturnType<typeof createMetrics>;
