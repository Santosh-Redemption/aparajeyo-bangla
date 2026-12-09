// The daily Supabase keep-alive (ADR-0003): Supabase Free pauses a project after ~7 days without
// activity. One read of the chat schema counts as activity and checks the schedule points at the
// migrated chatbot project. The schedule itself is configured by a human (ticket 0018).
// CLI: DATABASE_URL=… bun run db:keepalive
import postgres, { type Sql } from "postgres";

export async function keepAlive(sql: Sql): Promise<{ migrations: number }> {
  const [row] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM chat.schema_migrations`;
  return { migrations: row!.n };
}

if (import.meta.main) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("Set DATABASE_URL.");
    process.exit(1);
  }
  const sql = postgres(url, { max: 1, prepare: false, connect_timeout: 10, onnotice: () => {} });
  try {
    const { migrations } = await keepAlive(sql);
    console.log(`keep-alive ok: chat schema reachable, ${migrations} migrations applied`);
  } catch (err) {
    console.error(`keep-alive failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  } finally {
    await sql.end();
  }
}
