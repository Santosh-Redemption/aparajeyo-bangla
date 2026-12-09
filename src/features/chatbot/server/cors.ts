// CORS allowlist (ADR-0003; Chatbot API contract §1): the Map origins only, never `*`.
// CHAT_CORS_ORIGINS is a comma-separated list of origins (scheme://host[:port]). An entry may hold
// one `*`, which matches one or more of [a-z0-9-] inside a single host label, for Vercel preview
// URLs scoped to the team: `https://*-<team-slug>.vercel.app`.
import { cors } from "hono/cors";

const ORIGIN = /^https?:\/\/[a-z0-9.*-]+(:\d+)?$/;

/** Parses CHAT_CORS_ORIGINS; throws on a bare `*` or an entry that isn't an origin. */
export function parseCorsOrigins(list: string): string[] {
  const origins = list
    .split(",")
    .map((o) => o.trim().toLowerCase())
    .filter(Boolean);
  for (const origin of origins) {
    if (!ORIGIN.test(origin) || (origin.match(/\*/g)?.length ?? 0) > 1 || origin.includes("://*.")) {
      throw new Error(`CHAT_CORS_ORIGINS: "${origin}" is not an origin or an allowed pattern`);
    }
  }
  return origins;
}

const escape = (text: string) => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&");

export function originMatcher(patterns: readonly string[]): (origin: string) => boolean {
  const regexes = patterns.map((p) => new RegExp(`^${p.split("*").map(escape).join("[a-z0-9-]+")}$`));
  return (origin) => regexes.some((r) => r.test(origin.toLowerCase()));
}

/** The middleware: POST + Content-Type for the chat, GET for /health; Retry-After readable. */
export function corsAllowlist(patterns: readonly string[]) {
  const allowed = originMatcher(patterns);
  return cors({
    origin: (origin) => (origin && allowed(origin) ? origin : null),
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type"],
    exposeHeaders: ["Retry-After"],
    maxAge: 600,
  });
}
