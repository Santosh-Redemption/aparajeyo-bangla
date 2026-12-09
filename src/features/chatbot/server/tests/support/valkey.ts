// One Valkey logical database per test file, flushed before and after.
import Redis from "ioredis";
import { inject } from "vitest";

export async function createFileValkey(index: number) {
  const url = new URL(inject("valkeyUrl"));
  url.pathname = `/${index}`;
  const client = new Redis(url.toString());
  await client.flushdb();

  return {
    url: url.toString(),
    client,
    /** Every key in this file's database. */
    async keys(): Promise<string[]> {
      return client.keys("*");
    },
    async drop(): Promise<void> {
      await client.flushdb();
      await client.quit();
    },
  };
}

export type FileValkey = Awaited<ReturnType<typeof createFileValkey>>;
