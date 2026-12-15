import { createImgproxySigner } from "./imgproxy";
import { assertValidInternalToken } from "./internal";
import { assertValidHmacSecretHex } from "./ratelimit";

export interface TravelServerConfig {
  readonly port: number;
  readonly internalPort: number;
  readonly internalBindAddr: string;
  readonly databaseUrl: string;
  readonly valkeyUrl: string;
  readonly imgproxyBaseUrl: string;
  readonly imgproxyKeyHex: string;
  readonly imgproxySaltHex: string;
  readonly imgproxyBucket: string;
  readonly viewHmacSecretHex: string;
  readonly internalToken: string;
  readonly corsOrigins: readonly string[];
  readonly pinsCacheTtlSeconds: number;
  readonly detailCacheTtlSeconds: number;
  readonly searchCacheTtlSeconds: number;
}

function requireEnv(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string {
  const value = env[name]?.trim() ?? "";
  if (value.length === 0) {
    throw new Error(`Missing required Travel server environment variable: ${name}`);
  }
  return value;
}

function requirePostgresUrl(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string {
  const value = requireEnv(env, name);
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(`${name} must use postgres:// or postgresql:// protocol`);
  }
  return value;
}

function requireValkeyUrl(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string {
  const value = requireEnv(env, name);
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }
  if (parsed.protocol !== "valkey:") {
    throw new Error(`${name} must use valkey:// protocol`);
  }
  return value;
}

function parseIntEnv(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[name]?.trim();
  if (raw === undefined || raw === "") {
    return fallback;
  }
  if (!/^[0-9]+$/.test(raw)) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function parseCorsOrigins(raw: string | undefined): readonly string[] {
  if (raw === undefined || raw.trim() === "") {
    return ["http://localhost:3000"];
  }
  const origins = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (origins.length === 0) {
    throw new Error("CORS_ORIGINS must contain at least one valid origin when set");
  }
  return origins;
}

/**
 * Loads and validates all Travel API server environment variables fail-fast.
 * Throws immediately if any required URL, HMAC secret, or internal bearer token is missing or invalid.
 */
export function loadTravelServerConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): TravelServerConfig {
  const port = parseIntEnv(env, "PORT", 8004, 1, 65535);
  const internalPort = parseIntEnv(env, "INTERNAL_PORT", 8005, 1, 65535);
  const internalBindAddr = env.INTERNAL_BIND_ADDR?.trim() || "127.0.0.1";
  const databaseUrl = requirePostgresUrl(env, "DATABASE_URL");
  const valkeyUrl = requireValkeyUrl(env, "VALKEY_URL");

  const imgproxyBaseUrl = requireEnv(env, "IMGPROXY_BASE_URL");
  const imgproxyKeyHex = requireEnv(env, "IMGPROXY_KEY");
  const imgproxySaltHex = requireEnv(env, "IMGPROXY_SALT");
  const imgproxyBucket = env.IMGPROXY_BUCKET?.trim() || "travel-media";

  // Reuse imgproxy signer validation so malformed URLs, weak hex secrets, or invalid buckets fail at boot.
  createImgproxySigner({
    baseUrl: imgproxyBaseUrl,
    keyHex: imgproxyKeyHex,
    saltHex: imgproxySaltHex,
    bucket: imgproxyBucket,
  });

  const viewHmacSecretHex = requireEnv(env, "VIEW_HMAC_SECRET");
  assertValidHmacSecretHex(viewHmacSecretHex);

  const internalToken = assertValidInternalToken(
    requireEnv(env, "TRAVEL_INTERNAL_TOKEN"),
  );

  return {
    port,
    internalPort,
    internalBindAddr,
    databaseUrl,
    valkeyUrl,
    imgproxyBaseUrl,
    imgproxyKeyHex,
    imgproxySaltHex,
    imgproxyBucket,
    viewHmacSecretHex,
    internalToken,
    corsOrigins: parseCorsOrigins(env.CORS_ORIGINS),
    pinsCacheTtlSeconds: parseIntEnv(env, "PINS_CACHE_TTL_SECONDS", 3600, 1, 86400),
    detailCacheTtlSeconds: parseIntEnv(env, "DETAIL_CACHE_TTL_SECONDS", 3600, 1, 86400),
    searchCacheTtlSeconds: parseIntEnv(env, "SEARCH_CACHE_TTL_SECONDS", 3600, 1, 86400),
  };
}

