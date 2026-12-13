// Run with Bun (`bun run src/features/weather/api/server.ts`) on port 8004.
// Shares the local PostGIS 17 + Valkey 8.1 instances configured via DATABASE_URL and VALKEY_URL.
import { buildWeatherDeps, createWeatherApp } from "./app";
import { loadWeatherConfig } from "./config";

const config = loadWeatherConfig(process.env);
const deps = buildWeatherDeps(config);
const app = createWeatherApp(deps);

const server = {
  port: config.port,
  fetch: app.fetch,
};

export default server;
