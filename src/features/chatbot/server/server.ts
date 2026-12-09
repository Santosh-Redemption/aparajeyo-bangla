// Bun entrypoint. Every environment variable is listed in docs/agents/issues/0018 (Render).
//
// LLM (ticket 0013, ADR-0007): GEMINI_API_KEY (primary) and/or GROQ_API_KEY (fallback); at least one is
// required. Models: CHAT_PLANNER_MODEL and CHAT_COMPOSER_MODEL (Gemini, default gemini-3.5-flash-lite),
// CHAT_PLANNER_FALLBACK_MODEL (Groq, default openai/gpt-oss-20b) and CHAT_COMPOSER_FALLBACK_MODEL (Groq,
// default openai/gpt-oss-120b).
//
// Upstreams (ticket 0014): FOOD_API_BASE_URL (Food v0.5 /api/v1/food/search), NEWS_API_BASE_URL (News
// v2.4 /api/v1/news/search) and ALERTS_API_BASE_URL (News v2.3 /api/v1/alerts), each with a
// CHAT_UPSTREAM_TIMEOUT_MS budget (3000). Food and News results sit in an in-process LRU (200 entries,
// 5 minutes); the alerts list in the shared Valkey for 60 s.
//
// Guards (ticket 0012): VALKEY_URL (the Valkey shared with Food; chat:* keys only) for rate limits
// and the alerts cache, DATABASE_URL (the chatbot's Postgres, migrated by `bun run db:migrate`) for
// the Daily LLM Ledger and request metrics. Limits: CHAT_RATE_LIMIT_PER_MINUTE (10),
// CHAT_RATE_LIMIT_PER_DAY (60), CHAT_LLM_DAILY_CAP (500), CHAT_DEGRADED_LEDGER_FRACTION (0.25).
// CHAT_ID_SALT salts hashed IDs. CHAT_CORS_ORIGINS is the Map-origin allowlist (cors.ts).
//
// NODE_ENV=production requires all of the above and refuses the local-replay fixtures. Outside
// production, a missing upstream URL falls back to an in-memory fake (empty, or CHAT_FOOD_FIXTURE /
// CHAT_NEWS_FIXTURE / CHAT_ALERTS_FIXTURE), CHAT_LLM_FIXTURE replays a recorded LLM fixture, and the
// guards fall back to memory, each with a warning.
import postgres from "postgres";
import { inMemoryAlerts } from "./alerts/fake";
import { alertsHttp } from "./alerts/http";
import type { AlertListResponse, AlertsPort } from "./alerts/port";
import { createChatApp } from "./app";
import { parseCorsOrigins } from "./cors";
import { inMemoryFoodSearch } from "./food/fake";
import { foodHttp } from "./food/http";
import type { FoodSearchPort, FoodSearchResponse } from "./food/port";
import { degradableLedger, postgresLedger, type LedgerPort } from "./guards/ledger";
import { createRateLimit } from "./guards/rateLimit";
import { createValkey, offlineKv } from "./kv/valkey";
import { fixtureLlm, type LlmFixture } from "./llm/fake";
import { gemini } from "./llm/gemini";
import { groq } from "./llm/groq";
import type { LlmPort } from "./llm/port";
import { providerLlm, type ChainLink } from "./llm/providers";
import { consoleLogger } from "./log";
import { postgresMetrics } from "./metrics/requestMetrics";
import { inMemoryNewsSearch } from "./news/fake";
import { newsHttp } from "./news/http";
import type { NewsSearchItem, NewsSearchPort } from "./news/port";
import { DEFAULT_UPSTREAM_TIMEOUT_MS } from "./upstream/http";
import { cachedFoodSearch, cachedNewsSearch } from "./upstream/searchCache";

const env = (name: string, fallback = "") => process.env[name]?.trim() || fallback;
const production = env("NODE_ENV") === "production";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (production) {
  const required = [
    "FOOD_API_BASE_URL",
    "NEWS_API_BASE_URL",
    "ALERTS_API_BASE_URL",
    "CHAT_CORS_ORIGINS",
    "DATABASE_URL",
    "VALKEY_URL",
    "CHAT_ID_SALT",
  ];
  const missing = required.filter((name) => !env(name));
  if (!env("GEMINI_API_KEY") && !env("GROQ_API_KEY")) missing.push("GEMINI_API_KEY or GROQ_API_KEY");
  const fixtures = ["CHAT_LLM_FIXTURE", "CHAT_FOOD_FIXTURE", "CHAT_NEWS_FIXTURE", "CHAT_ALERTS_FIXTURE"].filter((n) => env(n));
  if (missing.length > 0 || fixtures.length > 0) {
    fail(
      [
        missing.length > 0 ? `NODE_ENV=production needs: ${missing.join(", ")}.` : "",
        fixtures.length > 0 ? `NODE_ENV=production refuses local-replay fixtures: ${fixtures.join(", ")}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
  }
}

function numberEnv(name: string, fallback: number): number {
  const raw = env(name);
  const value = raw === "" ? fallback : Number(raw);
  if (!Number.isFinite(value) || value < 0) fail(`${name} must be a non-negative number.`);
  return value;
}

async function readJson<T>(path: string): Promise<T> {
  return (await Bun.file(path).json()) as T;
}

async function createLlm(): Promise<LlmPort> {
  const fixturePath = env("CHAT_LLM_FIXTURE");
  if (fixturePath) {
    consoleLogger.warn("CHAT_LLM_FIXTURE is set: replaying a recorded fixture instead of calling Gemini/Groq");
    return fixtureLlm(await readJson<LlmFixture>(fixturePath));
  }
  const chain: ChainLink[] = [];
  if (env("GEMINI_API_KEY")) {
    chain.push({
      provider: gemini({ apiKey: env("GEMINI_API_KEY") }),
      plannerModel: env("CHAT_PLANNER_MODEL", "gemini-3.5-flash-lite"),
      composerModel: env("CHAT_COMPOSER_MODEL", "gemini-3.5-flash-lite"),
    });
  }
  if (env("GROQ_API_KEY")) {
    chain.push({
      provider: groq({ apiKey: env("GROQ_API_KEY") }),
      plannerModel: env("CHAT_PLANNER_FALLBACK_MODEL", "openai/gpt-oss-20b"),
      composerModel: env("CHAT_COMPOSER_FALLBACK_MODEL", "openai/gpt-oss-120b"),
    });
  }
  if (chain.length === 0) fail("Set GEMINI_API_KEY and/or GROQ_API_KEY (or CHAT_LLM_FIXTURE for local replay).");
  if (chain.length === 1) consoleLogger.warn("only one LLM provider is configured: no fallback", { provider: chain[0].provider.name });
  return providerLlm({ chain });
}

const timeoutMs = numberEnv("CHAT_UPSTREAM_TIMEOUT_MS", DEFAULT_UPSTREAM_TIMEOUT_MS);

async function createFood(): Promise<FoodSearchPort> {
  const baseUrl = env("FOOD_API_BASE_URL");
  if (baseUrl) return cachedFoodSearch(foodHttp({ baseUrl, timeoutMs }));
  consoleLogger.warn("FOOD_API_BASE_URL is not set: Food runs on the in-memory fake");
  const fixture = env("CHAT_FOOD_FIXTURE");
  return inMemoryFoodSearch(fixture ? await readJson<FoodSearchResponse>(fixture) : undefined);
}

async function createNews(): Promise<NewsSearchPort> {
  const baseUrl = env("NEWS_API_BASE_URL");
  if (baseUrl) return cachedNewsSearch(newsHttp({ baseUrl, timeoutMs }));
  consoleLogger.warn("NEWS_API_BASE_URL is not set: News runs on the in-memory fake");
  const fixture = env("CHAT_NEWS_FIXTURE");
  return inMemoryNewsSearch(fixture ? (await readJson<{ items: NewsSearchItem[] }>(fixture)).items : []);
}

async function createAlerts(): Promise<AlertsPort> {
  const baseUrl = env("ALERTS_API_BASE_URL");
  if (baseUrl) return alertsHttp({ baseUrl, timeoutMs });
  consoleLogger.warn("ALERTS_API_BASE_URL is not set: Alerts run on the in-memory fake");
  const fixture = env("CHAT_ALERTS_FIXTURE");
  return inMemoryAlerts(fixture ? (await readJson<AlertListResponse>(fixture)).items : []);
}

let corsOrigins: string[];
try {
  corsOrigins = parseCorsOrigins(env("CHAT_CORS_ORIGINS", "https://aparajeyobangla.live,http://localhost:3000"));
} catch (err) {
  fail((err as Error).message);
}

const [llm, food, news, alerts] = await Promise.all([createLlm(), createFood(), createNews(), createAlerts()]);
const port = numberEnv("PORT", 8003);

const idSalt = env("CHAT_ID_SALT");
if (!idSalt) consoleLogger.warn("CHAT_ID_SALT is not set: hashed IDs are unsalted");
const dailyCap = numberEnv("CHAT_LLM_DAILY_CAP", 500);
const degradedFraction = numberEnv("CHAT_DEGRADED_LEDGER_FRACTION", 0.25);

const kv = env("VALKEY_URL") ? createValkey(env("VALKEY_URL")) : offlineKv;
if (kv === offlineKv) consoleLogger.warn("VALKEY_URL is not set: rate limits and the alerts cache are per instance");
const rateLimit = createRateLimit({
  kv,
  limits: { perMinute: numberEnv("CHAT_RATE_LIMIT_PER_MINUTE", 10), perDay: numberEnv("CHAT_RATE_LIMIT_PER_DAY", 60) },
  idSalt,
});

// prepare: false, for Supabase's transaction pooler. A short connect timeout lets the Degraded Ledger
// take over quickly when the database is unreachable.
const sql = env("DATABASE_URL")
  ? postgres(env("DATABASE_URL"), { max: 3, prepare: false, connect_timeout: 3, idle_timeout: 30, onnotice: () => {} })
  : undefined;
const unavailable: LedgerPort = {
  reserve: () => Promise.reject(new Error("DATABASE_URL is not set")),
  record: () => Promise.reject(new Error("DATABASE_URL is not set")),
};
const ledger = degradableLedger(sql ? postgresLedger({ sql, cap: dailyCap }) : unavailable, { cap: dailyCap, degradedFraction });
const metrics = sql ? postgresMetrics({ sql }) : undefined;

const app = createChatApp({
  llm,
  food,
  alerts,
  news,
  kv,
  rateLimit,
  ledger,
  metrics,
  idSalt,
  corsOrigins,
  version: env("RENDER_GIT_COMMIT") || undefined,
});

// SSE streams last up to 60 s (contract §2.2); Bun's default idle timeout (10 s) would cut them.
const server = { port, fetch: app.fetch, idleTimeout: 75 };

export default server;
