// Force-refreshes every cached response (Guide §10.4 runbook): INCR food:epoch, logged.
//   bun run cache:bump -- --reason "<why>"     (from api/, with VALKEY_URL set)
// Exit codes: 0 bumped, 1 not bumped, 2 wrong usage.
import { parseArgs } from "node:util";
import { systemClock } from "../api/clock";
import { consoleLogger } from "../api/logger";
import { createMetrics } from "../api/metrics";
import { createValkeyCache } from "../api/valkey";

function refuse(problem: string): never {
  console.error(`cache:bump: ${problem}\nusage: bun run cache:bump -- --reason "<why>"`);
  process.exit(2);
}

function readReason(args: string[]): string {
  try {
    const { values } = parseArgs({ args, options: { reason: { type: "string" } } });
    return values.reason?.trim() || refuse("a reason is required");
  } catch (err) {
    return refuse((err as Error).message);
  }
}

const reason = readReason(process.argv.slice(2).filter((arg) => arg !== "--"));
const url = process.env.VALKEY_URL || refuse("VALKEY_URL is not set");
const cache = createValkeyCache(url, { logger: consoleLogger, metrics: createMetrics(), clock: systemClock });

try {
  const epoch = await cache.bumpEpoch(reason);
  console.log(`cache:bump: cache epoch bumped to ${epoch} (${reason})`);
} catch (err) {
  console.error("cache:bump: the epoch was not bumped", err);
  process.exitCode = 1;
} finally {
  cache.close();
}
