// v0.6 B-3 (ADR-F09): the chatbot reads GET /api/v1/food/search and checks at runtime only that `items` is an
// array and that `attribution_text` and `dataset_version` are strings (src/features/chatbot/server/food/http.ts,
// read-only to Food). The v0.6 search mocks must still pass that check.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { FoodSearchResponseSchema } from "../../../contract/schemas";

const mock = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../testdata/contract_mocks/${name}`, import.meta.url), "utf8"));

/** The chatbot's runtime check, as described in ADR-F09. */
function passesChatbotCheck(body: unknown): boolean {
  if (typeof body !== "object" || body === null) return false;
  const record = Object.fromEntries(Object.entries(body));
  return Array.isArray(record["items"]) && typeof record["attribution_text"] === "string"
    && typeof record["dataset_version"] === "string";
}

test.each(["food_search.json", "food_search_empty.json"])("the v0.6 search mock %s passes the chatbot's check", (name) => {
  const body = mock(name);

  expect(FoodSearchResponseSchema.parse(body).attribution_text).not.toBe("");
  expect(passesChatbotCheck(body)).toBe(true);
});
