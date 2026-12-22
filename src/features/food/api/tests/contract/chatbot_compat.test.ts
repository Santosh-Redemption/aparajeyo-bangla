// v0.6 B-3 (ADR-F09): the chatbot reads GET /api/v1/food/search and checks at runtime only that `items` is an
// array and that `attribution_text` and `dataset_version` are strings (src/features/chatbot/server/food/http.ts,
// read-only to Food). The v0.6 search mocks must still pass that check.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { FoodSearchCommunityResponseSchema, FoodSearchResponseSchema } from "../../../contract/schemas";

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

// v0.9 (ADR-F16, D3): community prices come in a sibling field, so the deployed chatbot, which reads items and
// matched_dishes only, still parses the response and never meets a community price as a brand's menu item.
test("the v0.9 community search mock passes the chatbot's check, and its community prices stay out of matched_dishes", () => {
  const body = mock("food_search_dish_community.json");

  expect(FoodSearchCommunityResponseSchema.parse(body).query.include_community).toBe(true);
  expect(passesChatbotCheck(body)).toBe(true);
  for (const item of FoodSearchResponseSchema.parse(body).items) {
    for (const dish of item.matched_dishes ?? []) expect(dish).not.toHaveProperty("tier");
  }
});

test("the v0.8 dish search mock is still without community fields", () => {
  const body = FoodSearchResponseSchema.parse(mock("food_search_dish.json"));

  expect(body.query).not.toHaveProperty("include_community");
  for (const item of body.items) expect(item).not.toHaveProperty("community_dishes");
});
