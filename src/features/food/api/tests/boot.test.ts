// Process boundary: the real entrypoint, started the way operators start it.
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, expect, inject, test } from "vitest";
import { connectFileDb, type FileDb } from "./support/pg";
import { insertImportRun } from "./support/fixtures";
import { validEnv, without } from "./support/env";

const SERVER = fileURLToPath(new URL("../server.ts", import.meta.url));
const BOOT_BUDGET_MS = 3000;

let db: FileDb;
let child: ChildProcess | null = null;

beforeAll(async () => {
  db = connectFileDb();
  await insertImportRun(db.sql);
});
afterEach(() => {
  child?.kill();
  child = null;
});
afterAll(() => db.close());

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as { port: number };
  probe.close();
  return port;
}

/** Runs from an empty directory so that no developer .env file is picked up. */
function startServer(env: Record<string, string>) {
  const { PATH, SystemRoot, TEMP } = process.env;
  // Typed loosely: the Next app's ProcessEnv augmentation makes NODE_ENV mandatory.
  const childEnv: Record<string, string | undefined> = { PATH, SystemRoot, TEMP, ...env };
  const started = spawn(process.execPath, [SERVER], {
    cwd: tmpdir(),
    env: childEnv as NodeJS.ProcessEnv,
    stdio: ["ignore", "ignore", "pipe"],
  });
  let stderr = "";
  started.stderr!.on("data", (chunk) => (stderr += chunk));
  child = started;
  return { process: started, stderr: () => stderr };
}

const liveEnv = async (port: number) =>
  validEnv({
    PORT: String(port),
    FOOD_INTERNAL_PORT: String(await freePort()),
    DATABASE_URL: db.url,
    VALKEY_URL: inject("valkeyUrl"),
  });

test("c1 serves health within 3 s of starting", async () => {
  const port = await freePort();
  const deadline = Date.now() + BOOT_BUDGET_MS;
  const server = startServer(await liveEnv(port));

  let status = 0;
  while (status !== 200 && Date.now() < deadline) {
    try {
      status = (await fetch(`http://127.0.0.1:${port}/api/v1/food/health`)).status;
    } catch {
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  expect(status, server.stderr()).toBe(200);
});

/** Stands in for SigNoz and Sentry: records the path of everything sent to it. */
function startCollector() {
  const paths = new Set<string>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      paths.add(new URL(request.url).pathname);
      return Response.json({});
    },
  });
  return { url: `127.0.0.1:${server.port}`, paths, stop: () => server.stop(true) };
}

test("exports metrics over OTLP and reports an unhandled error to Sentry", async () => {
  const collector = startCollector();
  const port = await freePort();
  const server = startServer({
    ...(await liveEnv(port)),
    DATABASE_URL: "postgresql://nobody@127.0.0.1:1/nowhere", // every pins request fails
    OTEL_EXPORTER_OTLP_ENDPOINT: `http://${collector.url}`,
    OTEL_METRIC_EXPORT_INTERVAL: "200",
    SENTRY_DSN: `http://public@${collector.url}/42`,
  });

  try {
    await expect
      .poll(() => fetch(`http://127.0.0.1:${port}/api/v1/pins?overlay=food`).then((r) => r.status, () => 0), {
        timeout: BOOT_BUDGET_MS,
      })
      .toBe(500);
    await expect
      .poll(() => [...collector.paths].sort(), { timeout: 10_000, message: server.stderr() })
      .toEqual(["/api/42/envelope/", "/v1/metrics"]);
  } finally {
    await collector.stop();
  }
});

test("c2 exits with code 1 and names the missing variable", async () => {
  const server = startServer(without(await liveEnv(await freePort()), "DATABASE_URL"));

  const [code] = await once(server.process, "close", { signal: AbortSignal.timeout(BOOT_BUDGET_MS) });

  expect(code).toBe(1);
  expect(server.stderr()).toContain("DATABASE_URL");
});
