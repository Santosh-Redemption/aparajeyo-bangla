// MetricsPort: one anonymized row per chat request in chat.request_metrics (ADR-0008). Recording
// never fails a request: an error is logged and the row dropped.
import type { Sql } from "postgres";
import { consoleLogger, errorFields, type Logger } from "../log";

/** CONTEXT: Turn Outcome. */
export type TurnOutcome = "answered" | "clarified" | "refused" | "busy" | "rate_limited" | "error";

export interface RequestMetric {
  /** hashId("visitor", …): never the raw Visitor ID. */
  visitor_hash: string;
  outcome: TurnOutcome;
  refusal_reason: string | null;
  intents: string[];
  domains: string[];
  answer_lang: "bn" | "en" | null;
  provider: string | null;
  model: string | null;
  fallback_used: boolean;
  llm_calls: number;
  input_tokens: number;
  output_tokens: number;
  latency_ms: number;
}

export interface MetricsPort {
  record(metric: RequestMetric): Promise<void>;
}

export const METRICS_RETENTION_DAYS = 90;
const PURGE_EVERY_MS = 24 * 60 * 60 * 1000;

/**
 * Rows older than 90 days are deleted by the first write of each instance, then at most once a day:
 * plain Postgres has no scheduler, and a write is the only time the table grows.
 */
export function postgresMetrics(deps: { sql: Sql; logger?: Logger }): MetricsPort {
  const { sql } = deps;
  const logger = deps.logger ?? consoleLogger;
  let purgedAt = Number.NEGATIVE_INFINITY;

  async function purgeExpired() {
    if (Date.now() - purgedAt < PURGE_EVERY_MS) return;
    purgedAt = Date.now();
    await sql`
      DELETE FROM chat.request_metrics
      WHERE created_at < now() - make_interval(days => ${METRICS_RETENTION_DAYS})`;
  }

  return {
    async record(m) {
      try {
        await sql`INSERT INTO chat.request_metrics ${sql({ ...m, latency_ms: Math.round(m.latency_ms) })}`;
        await purgeExpired();
      } catch (err) {
        logger.warn("request metrics: row not written", errorFields(err));
      }
    },
  };
}
