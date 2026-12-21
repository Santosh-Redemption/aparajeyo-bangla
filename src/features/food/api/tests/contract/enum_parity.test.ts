// The SQL CHECK constraints accept exactly the values of the TypeScript enum tuples.
import { afterAll, expect, test } from "vitest";
import { FOOD_CATEGORIES, FOOD_CUISINES, MENU_LINK_RULES, MENU_SCOPES, MENU_SOURCE_STATUSES } from "../../../contract/enums";
import { connectFileDb } from "../support/pg";

const db = connectFileDb();
afterAll(() => db.close());

/** The string literals of the constraint's ARRAY[...] list, as Postgres reports it. */
async function allowedBy(constraint: string, table = "places"): Promise<string[]> {
  const [row] = await db.sql`SELECT pg_get_constraintdef(oid) AS definition
    FROM pg_constraint WHERE conname = ${constraint} AND conrelid = ${table}::regclass`;
  const list = /ARRAY\[([^\]]*)\]/.exec(row!.definition)![1]!;
  return [...list.matchAll(/'([^']*)'/g)].map((match) => match[1]!).sort();
}

test.each([
  ["places_food_category_chk", FOOD_CATEGORIES],
  ["places_food_cuisines_chk", FOOD_CUISINES],
])("c1 %s contains exactly the enum members", async (constraint, members) => {
  expect(await allowedBy(constraint)).toEqual([...members].sort());
});

// v0.8 (ADR-F15): the menu unions.
test.each([
  ["menu_sources_scope_check", "menu_sources", MENU_SCOPES],
  ["menu_sources_status_check", "menu_sources", MENU_SOURCE_STATUSES],
  ["place_menu_links_linked_by_check", "place_menu_links", MENU_LINK_RULES],
])("c2 %s contains exactly the enum members", async (constraint, table, members) => {
  expect(await allowedBy(constraint, table)).toEqual([...members].sort());
});
