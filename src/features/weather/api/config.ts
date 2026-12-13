export interface WeatherConfig {
  readonly nodeEnv: string;
  readonly port: number;
  readonly databaseUrl: string;
  readonly valkeyUrl: string;
  readonly corsAllowedOrigins: readonly string[];
}

export const DEFAULT_WEATHER_API_PORT = 8004;
const DEFAULT_VALKEY_URL = "redis://127.0.0.1:6382/0";
const DEFAULT_CORS_ORIGIN = "http://localhost:3000,http://127.0.0.1:3000";

export function loadWeatherConfig(
  env: Readonly<Record<string, string | undefined>>,
): WeatherConfig {
  const nodeEnv = env.NODE_ENV?.trim() || "development";
  const rawPort = env.WEATHER_API_PORT?.trim() || env.PORT?.trim();
  const port = rawPort ? Number(rawPort) : DEFAULT_WEATHER_API_PORT;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid weather API port: ${rawPort}`);
  }

  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to start the Weather API.");
  }

  const valkeyUrl = env.VALKEY_URL?.trim() || DEFAULT_VALKEY_URL;

  const rawOrigins = env.CORS_ALLOWED_ORIGINS?.trim() || DEFAULT_CORS_ORIGIN;
  const corsAllowedOrigins = rawOrigins
    .split(",")
    .map((o) => o.trim())
    .filter((o) => o.length > 0);

  if (corsAllowedOrigins.length === 0) {
    throw new Error("CORS_ALLOWED_ORIGINS must specify at least one origin.");
  }
  if (nodeEnv === "production" && corsAllowedOrigins.includes("*")) {
    throw new Error('CORS_ALLOWED_ORIGINS cannot contain "*" in production.');
  }

  return {
    nodeEnv,
    port,
    databaseUrl,
    valkeyUrl,
    corsAllowedOrigins,
  };
}
