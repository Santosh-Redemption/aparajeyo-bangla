// The OpenTelemetry SDK's own reader, collected on demand: what an exporter would send.
import { MetricReader } from "@opentelemetry/sdk-metrics";

class InMemoryReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {}
  protected async onShutdown(): Promise<void> {}
}

export function createInMemoryReader() {
  const reader = new InMemoryReader();

  /** The data points of `name` whose attributes include `labels`. */
  async function points(name: string, labels: Record<string, string> = {}) {
    const { resourceMetrics } = await reader.collect();
    return resourceMetrics.scopeMetrics
      .flatMap((scope) => scope.metrics)
      .filter((metric) => metric.descriptor.name === name)
      .flatMap((metric) => metric.dataPoints as { attributes: Record<string, unknown>; value: unknown }[])
      .filter((point) => Object.entries(labels).every(([key, value]) => point.attributes[key] === value));
  }

  /** The sum of a counter over those points. */
  async function total(name: string, labels: Record<string, string> = {}): Promise<number> {
    return (await points(name, labels)).reduce((sum, point) => sum + (point.value as number), 0);
  }

  return { reader, points, total };
}
