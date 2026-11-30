// Where the API's signals go (Guide §10 Slice 4.8): metrics over OTLP to SigNoz, exceptions to
// Sentry. Both are required in production and optional elsewhere (config.ts).
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import * as Sentry from "@sentry/bun";
import type { Config } from "./config";
import type { Logger } from "./logger";
import { createMetrics } from "./metrics";

/** Passes every entry on, and reports the errors to Sentry. */
function reportingErrors(logger: Logger): Logger {
  return {
    info: logger.info,
    warn: logger.warn,
    error(context, message) {
      logger.error(context, message);
      if (context.err === undefined) Sentry.captureMessage(message, "error");
      else Sentry.captureException(context.err);
    },
  };
}

export function createTelemetry(config: Config["telemetry"], logger: Logger) {
  const { otlpEndpoint, exportIntervalMs, sentryDsn } = config;
  const readers = [];
  if (otlpEndpoint) {
    const url = `${otlpEndpoint.replace(/\/+$/, "")}/v1/metrics`;
    readers.push(
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({ url }),
        exportIntervalMillis: exportIntervalMs,
        // The SDK refuses a timeout longer than the interval.
        exportTimeoutMillis: Math.min(exportIntervalMs, 30_000),
      }),
    );
  }
  if (sentryDsn) {
    // The SDK collects everything unless told otherwise. A report needs the error and where it was
    // thrown: no client's address, headers or query, no SQL values and no local variables.
    Sentry.init({
      dsn: sentryDsn,
      tracesSampleRate: 0,
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
        databaseQueryData: false,
        stackFrameVariables: false,
      },
    });
  }

  return { metrics: createMetrics(readers), logger: sentryDsn ? reportingErrors(logger) : logger };
}
