// The API's signals (Guide §10.3), recorded with the OpenTelemetry SDK. server.ts gives it the reader
// that exports them; without a reader they are recorded and never sent.
import type { Counter } from "@opentelemetry/api";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { MeterProvider, type IMetricReader } from "@opentelemetry/sdk-metrics";

type Labels = Readonly<Record<string, string>>;

// The SDK's default buckets suit milliseconds. 0.4 s is the p95 budget (Guide §10.1).
const SECONDS_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.75, 1, 2.5, 5, 10];

export function createMetrics(readers: IMetricReader[] = []) {
  const provider = new MeterProvider({ resource: resourceFromAttributes({ "service.name": "food-api" }), readers });
  const meter = provider.getMeter("food-api");
  const counters = new Map<string, Counter>();
  const durations = meter.createHistogram("food_api_request_duration_seconds", {
    unit: "s",
    advice: { explicitBucketBoundaries: SECONDS_BUCKETS },
  });

  return {
    increment(name: string, labels: Labels): void {
      const counter = counters.get(name) ?? meter.createCounter(name);
      counters.set(name, counter);
      counter.add(1, labels);
    },
    observeDuration(route: string, seconds: number): void {
      durations.record(seconds, { route });
    },
    /** Sends what has not been sent yet and stops the readers. */
    shutdown: () => provider.shutdown(),
  };
}

export type Metrics = ReturnType<typeof createMetrics>;
