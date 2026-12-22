// Rule P1 on write (spec v0.9 §5.1 step 9): a place that serves an official menu takes no community price.
import { afterAll, beforeAll, expect, test } from "vitest";
import { dishPriceClient, type DishPriceClient, draft, newToken, problem, rowsOf, saved } from "../support/dish_prices";
import { brandMenuOf, insertMenu, insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

let db: FileDb;
let api: DishPriceClient;
beforeAll(() => {
  db = connectFileDb();
  api = dishPriceClient({ databaseUrl: db.url });
});
afterAll(async () => {
  await api.close();
  await db.close();
});

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
async function placeWithMenu(id: string, seen: Date, inactive: string[] = []) {
  const place = await insertPlace(db.sql);
  await insertMenu(db.sql, place, brandMenuOf(id, [["Kacchi", 350]], seen), { inactive });
  return place;
}

test("c1 a place with a served official menu is OFFICIAL_MENU_PRESENT, also through a merged ID", async () => {
  const place = await placeWithMenu("served", daysAgo(59));
  const merged = await insertPlace(db.sql, { merged_into: place });
  for (const id of [place, merged]) {
    const token = newToken();
    expect(await problem(await api.create(id, draft(), { token }))).toEqual([409, "OFFICIAL_MENU_PRESENT"]);
    expect(await rowsOf(db.sql, token)).toEqual([]);
  }
});

test("c1 a repeat still gets its first answer after an official menu arrived", async () => {
  const place = await insertPlace(db.sql);
  const token = newToken();
  const body = draft();
  const { id } = await saved(await api.create(place, body, { token }));
  await insertMenu(db.sql, place, brandMenuOf("arrived", [["Kacchi", 350]], daysAgo(0)));

  expect(await saved(await api.create(place, body, { token }), 200)).toMatchObject({ id, state: "hidden_by_official" });
});

test("c2 a menu not confirmed for 60 days, a retired one and one without dishes close nothing", async () => {
  const retired = await placeWithMenu("retired", daysAgo(1));
  await db.sql`UPDATE menu_sources SET status = 'retired' WHERE id = 'retired'`;
  for (const place of [await placeWithMenu("old", daysAgo(61)), retired, await placeWithMenu("empty", daysAgo(1), ["Kacchi"])]) {
    expect((await saved(await api.create(place))).state).toBe("published");
  }
});
