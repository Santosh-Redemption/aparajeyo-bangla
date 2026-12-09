// Process boot (ticket 0014): `bun server.ts` really starts and serves GET /health, and a production
// boot with missing configuration exits instead of serving fakes. No secrets: the LLM is a replayed
// fixture, and Postgres/Valkey are left unset (the in-memory fallbacks are used).
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, expect, test } from "vitest";

const SERVER_DIR = fileURLToPath(new URL("..", import.meta.url));
const children: ReturnType<typeof Bun.spawn>[] = [];

afterEach(() => {
  for (const child of children.splice(0)) child.kill();
});

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => resolve(port));
    });
  });
}

/** Only what the boot needs: never the developer's own env (keys, URLs). */
function spawnServer(env: Record<string, string>) {
  const child = Bun.spawn(["bun", "server.ts"], {
    cwd: SERVER_DIR,
    env: { PATH: process.env.PATH ?? "", SYSTEMROOT: process.env.SYSTEMROOT ?? "", ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  children.push(child);
  return child;
}

test("bun server.ts boots and answers GET /health on $PORT", { timeout: 20_000 }, async () => {
  const port = await freePort();
  spawnServer({ PORT: String(port), CHAT_LLM_FIXTURE: "tests/fixtures/llm/smalltalk_hi.json", RENDER_GIT_COMMIT: "boot-test" });

  let res: Response | undefined;
  for (let i = 0; i < 100 && !res; i++) {
    res = await fetch(`http://127.0.0.1:${port}/health`).catch(() => undefined);
    if (!res) await new Promise((r) => setTimeout(r, 100));
  }

  expect(res?.status).toBe(200);
  expect(await res!.json()).toMatchObject({ status: "ok", service: "rag_chatbot", version: "boot-test" });
});

test("a production boot without the upstream URLs, CORS origins or stores exits non-zero and names what's missing", { timeout: 20_000 }, async () => {
  const port = await freePort();
  const child = spawnServer({ PORT: String(port), NODE_ENV: "production", GROQ_API_KEY: "test-not-a-key" });

  const code = await child.exited;
  const stderr = await new Response(child.stderr as ReadableStream).text();

  expect(code).not.toBe(0);
  for (const name of ["FOOD_API_BASE_URL", "NEWS_API_BASE_URL", "ALERTS_API_BASE_URL", "CHAT_CORS_ORIGINS", "DATABASE_URL", "VALKEY_URL", "CHAT_ID_SALT"]) {
    expect(stderr).toContain(name);
  }
  expect(stderr).not.toContain("test-not-a-key");
});

test("a production boot refuses the local-replay fixtures", { timeout: 20_000 }, async () => {
  const child = spawnServer({ NODE_ENV: "production", CHAT_LLM_FIXTURE: "tests/fixtures/llm/smalltalk_hi.json" });
  expect(await child.exited).not.toBe(0);
  expect(await new Response(child.stderr as ReadableStream).text()).toContain("CHAT_LLM_FIXTURE");
});
