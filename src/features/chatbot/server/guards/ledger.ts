// LedgerPort (CONTEXT: Ports): the global Daily LLM Ledger in the chatbot's Postgres (ADR-0007).
// A request takes its Planner call from today's BST budget before the stream opens; when the budget
// is spent the request gets `busy` and no LLM is called.
import type { Sql } from "postgres";
import { bstDate } from "../clock";
import { consoleLogger, errorFields, type Logger } from "../log";

export interface LedgerPort {
  /** Takes one LLM call from today's budget. False when the daily cap is reached. */
  reserve(): Promise<boolean>;
  /** Counts one more LLM call today (the Composer's): already admitted, so never refused. */
  record(): Promise<void>;
}

/**
 * The Degraded Ledger (ADR-0007): while the primary Ledger fails (Postgres unreachable), this instance
 * counts in memory against a conservative fraction of the real cap, and logs a warning. It never
 * fails closed. Calls counted in memory are not written back.
 */
export function degradableLedger(
  primary: LedgerPort,
  deps: { cap: number; degradedFraction: number; logger?: Logger; now?: () => Date },
): LedgerPort {
  const logger = deps.logger ?? consoleLogger;
  const localCap = Math.floor(deps.cap * deps.degradedFraction);
  let local = { day: "", calls: 0 };
  let degraded = false;

  function countLocally(err: unknown): number {
    if (!degraded) {
      degraded = true;
      logger.warn("degraded ledger: Postgres unreachable, capping LLM calls in memory on this instance", {
        local_cap: localCap,
        ...errorFields(err),
      });
    }
    const day = bstDate((deps.now ?? (() => new Date()))());
    if (local.day !== day) local = { day, calls: 0 };
    return local.calls;
  }

  return {
    async reserve() {
      try {
        const ok = await primary.reserve();
        degraded = false;
        return ok;
      } catch (err) {
        if (countLocally(err) >= localCap) return false;
        local.calls += 1;
        return true;
      }
    },
    async record() {
      try {
        await primary.record();
        degraded = false;
      } catch (err) {
        countLocally(err);
        local.calls += 1;
      }
    },
  };
}

export function postgresLedger(deps: { sql: Sql; cap: number; now?: () => Date }): LedgerPort {
  const { sql, cap } = deps;
  const today = () => bstDate((deps.now ?? (() => new Date()))());

  return {
    async reserve() {
      if (cap <= 0) return false;
      const rows = await sql`
        INSERT INTO chat.llm_daily_ledger AS l (day, llm_calls) VALUES (${today()}, 1)
        ON CONFLICT (day) DO UPDATE SET llm_calls = l.llm_calls + 1, updated_at = now()
          WHERE l.llm_calls < ${cap}
        RETURNING llm_calls`;
      return rows.length > 0;
    },
    async record() {
      await sql`
        INSERT INTO chat.llm_daily_ledger AS l (day, llm_calls) VALUES (${today()}, 1)
        ON CONFLICT (day) DO UPDATE SET llm_calls = l.llm_calls + 1, updated_at = now()`;
    },
  };
}
