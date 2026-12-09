// Vitest globalSetup for the `containers` project: one Postgres and one Valkey server for the run
// (ADR-0010). Each test file takes its own database (db.ts) and its own Valkey logical DB (valkey.ts).
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { GenericContainer, Wait } from "testcontainers";
import type { TestProject } from "vitest/node";

export const POSTGRES_IMAGE = "postgres:17-alpine";
export const VALKEY_IMAGE = "valkey/valkey:8.1-alpine";
/**
 * Memory caps in GiB, so a run fits the 3.4 GiB budget (ADR-0010): this Postgres, the Degraded Ledger
 * test's own Postgres, Valkey, and the vitest workers.
 */
export const POSTGRES_MEMORY_GIB = 0.25;
export const VALKEY_MEMORY_GIB = 0.0625;

/** A Postgres server for tests, memory-capped. */
export const postgresContainer = () =>
  new PostgreSqlContainer(POSTGRES_IMAGE).withResourcesQuota({ memory: POSTGRES_MEMORY_GIB });

declare module "vitest" {
  export interface ProvidedContext {
    pgServerUrl: string;
    valkeyUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const [pg, valkey] = await Promise.all([
    postgresContainer().start(),
    new GenericContainer(VALKEY_IMAGE)
      // As the shared Render Key Value: 25 MB, evicting only keys with a TTL (ADR-0003, ticket 0015).
      .withCommand(["valkey-server", "--maxmemory", "25mb", "--maxmemory-policy", "volatile-lru"])
      .withResourcesQuota({ memory: VALKEY_MEMORY_GIB })
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage("Ready to accept connections"))
      .start(),
  ]);
  project.provide("pgServerUrl", `${pg.getConnectionUri()}?sslmode=disable`);
  project.provide("valkeyUrl", `redis://${valkey.getHost()}:${valkey.getMappedPort(6379)}/0`);

  return async () => {
    await Promise.all([pg.stop(), valkey.stop()]);
  };
}
