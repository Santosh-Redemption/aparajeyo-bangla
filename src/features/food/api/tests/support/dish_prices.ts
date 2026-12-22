// What the tests of the community dish price routes share (contract v0.9 §2.9).
import type postgres from "postgres";
import { expect } from "vitest";
import { DishPriceResponseSchema, OwnDishPricesResponseSchema } from "../../../contract/schemas";
import { reviewerHash } from "../../reviewer";
import { createTestApp, type TestApp, type TestAppOptions } from "./app";

const SECRET = "03".repeat(32); // the test app's

export const newToken = () => `token-${crypto.randomUUID()}`;
/** What the API stores for a token, and for a network. */
export const hashOf = (token: string) => reviewerHash(SECRET, { token, ip: null });
export const ipHashOf = (ip: string) => reviewerHash(SECRET, { ip });

let hosts = 0;
/** Another phone on another network, so that no test uses up the rate limit of the next one. */
export const newIp = () => `10.9.${Math.floor(++hosts / 250)}.${(hosts % 250) + 1}`;

/** Today in Dhaka, or `days` later (negative: earlier). */
export const dhakaDay = (now: number, days = 0) =>
  new Date(now + 6 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);

export const draft = (overrides: Record<string, unknown> = {}) => ({
  client_id: crypto.randomUUID(), category: "biryani_polao", dish_name: "Kacchi Biryani", price_bdt: 320, ...overrides,
});

/** The database URL of the API's own role, so that a missing grant fails a test. */
export function asFoodApi(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  url.searchParams.set("role", "food_api");
  return url.toString();
}

export interface Sender {
  token?: string | null;
  ip?: string;
  app?: TestApp;
}

/** Sends requests to `main`, or to the app a request names, and closes them all. */
export function dishPriceClient(options: TestAppOptions) {
  const apps: TestApp[] = [];
  const appWith = (overrides: Partial<TestAppOptions> = {}) => {
    const app = createTestApp({ communityMenusMode: "on", ...options, databaseUrl: asFoodApi(options.databaseUrl), ...overrides });
    apps.push(app);
    return app;
  };
  const main = appWith();

  const send = (method: string, path: string, body?: unknown, { token = newToken(), ip = newIp(), app = main }: Sender = {}) =>
    app.app.request(`/api/v1/${path}`, {
      method,
      headers: {
        "X-Forwarded-For": ip,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(token === null ? {} : { "X-Author-Token": token }),
      },
      ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });

  return {
    main,
    appWith,
    send,
    create: (placeId: string, body: unknown = draft(), sender?: Sender) => send("POST", `pins/food/${placeId}/dish-prices`, body, sender),
    confirm: (id: string, sender?: Sender) => send("PUT", `food/dish-prices/${id}/confirmation`, undefined, sender),
    report: (id: string, sender?: Sender, body: unknown = { reason: "wrong_price" }) => send("POST", `food/dish-prices/${id}/reports`, body, sender),
    remove: (id: string, sender?: Sender) => send("DELETE", `food/dish-prices/${id}`, undefined, sender),
    mine: (placeId: string, sender?: Sender) => send("GET", `food/dish-prices/mine?place_id=${placeId}`, undefined, sender),
    async close(): Promise<void> {
      for (const app of apps) await app.close();
    },
  };
}

export type DishPriceClient = ReturnType<typeof dishPriceClient>;

/** The price in an answer to a create: 201 when it is new, 200 when it is a repeat. */
export async function saved(res: Response, status = 201) {
  expect(res.status, await res.clone().text()).toBe(status);
  return DishPriceResponseSchema.parse(await res.json()).dish_price;
}

export async function listed(res: Response) {
  expect(res.status, await res.clone().text()).toBe(200);
  return OwnDishPricesResponseSchema.parse(await res.json());
}

export async function problem(res: Response): Promise<[number, string]> {
  const body: { error: { code: string; message: string } } = await res.json();
  expect(body.error.message).not.toBe("");
  return [res.status, body.error.code];
}

export const rowsOf = async (sql: postgres.Sql, token: string) =>
  [...await sql`SELECT * FROM ugc.community_dish_prices WHERE author_token_hash = ${hashOf(token)} ORDER BY created_at, id`];

export const rowOf = async (sql: postgres.Sql, id: string) =>
  (await sql`SELECT * FROM ugc.community_dish_prices WHERE id = ${id}`)[0]!;

/**
 * Sends requests that really overlap: nobody can write a price until every one of them waits for a lock.
 * `sql` needs two connections.
 */
export async function overlapping(sql: postgres.Sql, requests: (() => Response | Promise<Response>)[]): Promise<Response[]> {
  let answers: Promise<Response[]> | undefined;
  await sql.begin(async (tx) => {
    await tx`LOCK TABLE ugc.community_dish_prices IN EXCLUSIVE MODE`; // others can still read
    answers = Promise.all(requests.map(async (request) => await request()));
    await expect.poll(async () => {
      const [row] = await sql`
        SELECT count(DISTINCT pid)::int AS waiting FROM pg_locks JOIN pg_stat_activity USING (pid)
        WHERE NOT granted AND datname = current_database()`;
      return row!.waiting;
    }, { timeout: 5000 }).toBe(requests.length);
  });
  return await answers!;
}
