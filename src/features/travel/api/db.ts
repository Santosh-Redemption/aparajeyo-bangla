import postgres from "postgres";

/** Optional pool configuration for creating a Travel PostgreSQL client. */
export interface PgPoolOptions {
  readonly max?: number;
}

/** Creates a lazy `postgres.js` connection pool for the Travel API and workers. */
export function createPgPool(url: string, options?: PgPoolOptions) {
  return postgres(url, {
    max: options?.max ?? 10,
    idle_timeout: 20,
    connect_timeout: 10,
    onnotice: () => {},
  });
}

/** Shared PostgreSQL client type for Travel repositories and migrations. */
export type PgPool = ReturnType<typeof createPgPool>;

