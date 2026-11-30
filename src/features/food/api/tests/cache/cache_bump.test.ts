/// <reference types="bun" />
// Runbook (Guide §10.4): "force-refresh every cached response" -> bun run cache:bump -- --reason "<why>".
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { createFileValkey, type FileValkey } from "../support/valkey";

const API = fileURLToPath(new URL("../..", import.meta.url));

let valkey: FileValkey;

beforeAll(async () => {
  valkey = await createFileValkey(5);
});
beforeEach(() => valkey.client.flushdb());
afterAll(() => valkey.drop());

/** The command as an operator types it. */
async function cacheBump(args: string[], valkeyUrl: string = valkey.url) {
  const proc = Bun.spawn([process.execPath, "run", "cache:bump", ...args], {
    cwd: API,
    env: { ...process.env, VALKEY_URL: valkeyUrl },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { exitCode, stdout, stderr };
}

describe("bun run cache:bump", () => {
  test("increments the epoch and logs it with the reason", async () => {
    await valkey.client.set("food:epoch", "41");

    const run = await cacheBump(["--", "--reason", "an editor change is not visible"]);

    expect(run.exitCode, run.stderr).toBe(0);
    expect(await valkey.client.get("food:epoch")).toBe("42");
    expect(run.stdout).toContain("cache epoch bumped to 42 (an editor change is not visible)");
  });

  test.each([[[]], [["--", "--reason", "  "]], [["--", "--why", "a typo"]]])(
    "changes nothing without a reason: %j",
    async (args) => {
      const run = await cacheBump(args);

      expect(run.exitCode).toBe(2);
      expect(run.stderr).toContain('usage: bun run cache:bump -- --reason "<why>"');
      expect(await valkey.client.get("food:epoch")).toBeNull();
    },
  );

  test("fails when Valkey cannot be reached", async () => {
    const run = await cacheBump(["--", "--reason", "x"], "redis://127.0.0.1:1/0");

    expect(run.exitCode).toBe(1);
    expect(run.stderr).toContain("cache:bump: the epoch was not bumped");
  });

  test("names VALKEY_URL when it is unset", async () => {
    const run = await cacheBump(["--", "--reason", "x"], "");

    expect(run.exitCode).toBe(2);
    expect(run.stderr).toContain("VALKEY_URL is not set");
  });
});
