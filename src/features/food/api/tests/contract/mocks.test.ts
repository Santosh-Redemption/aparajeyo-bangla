// Mock validity (README §5). Every rule is shown to catch a deliberately broken copy of the real mocks.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, test } from "vitest";
import { mockKind } from "../../../scripts/mock-kind";
import { validateMocks } from "../../../scripts/validate-mocks";

const MOCKS = fileURLToPath(new URL("../../../testdata/contract_mocks", import.meta.url));
const PINS = "food_pins.geojson.json";
const DETAIL = "food_pin_detail.json";

const temporary: string[] = [];
afterEach(() => temporary.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** A copy of the real mocks with one file rewritten. */
function broken(file: string, rewrite: (text: string) => string): string {
  const dir = mkdtempSync(join(tmpdir(), "food-mocks-"));
  temporary.push(dir);
  cpSync(MOCKS, dir, { recursive: true });
  const path = join(dir, file);
  writeFileSync(path, rewrite(readFileSync(path, "utf8")));
  return dir;
}

/** The mocks are untyped here on purpose: the point is to give them shapes they must not have. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Mock = any;
const edit = (change: (mock: Mock) => void) => (text: string) => {
  const mock = JSON.parse(text);
  change(mock);
  return JSON.stringify(mock);
};

const violation = (rule: string, file: string) => expect.objectContaining({ rule, file });

test("the vendored mocks break no rule", () => {
  expect(validateMocks(MOCKS)).toEqual([]);
});

test.each([PINS, DETAIL])("c1 %s must be valid JSON", (file) => {
  const dir = broken(file, (text) => text.slice(0, -20));

  expect(validateMocks(dir)).toContainEqual(violation("c1", file));
});

test.each([PINS, DETAIL])("c1 %s must parse with its schema", (file) => {
  const dir = broken(file, edit((mock) => delete (mock.features?.[0].properties ?? mock).category));

  expect(validateMocks(dir)).toContainEqual(violation("c1", file));
});

test("c1 a directory without mocks does not pass by default", () => {
  const dir = mkdtempSync(join(tmpdir(), "food-mocks-"));
  temporary.push(dir);

  expect(validateMocks(dir).map((v) => v.rule)).toContain("c1");
});

const OTHER_ID = "00000000-0000-4000-8000-000000000000";

test("c2 feature.id must equal properties.id", () => {
  const dir = broken(PINS, edit((mock) => (mock.features[0].properties.id = OTHER_ID)));

  expect(validateMocks(dir)).toContainEqual(violation("c2", PINS));
});

test.each([
  ["west", [87.9, 23.8]],
  ["east", [93.1, 23.8]],
  ["south", [90.4, 20.4]],
  ["north", [90.4, 26.9]],
])("c3 coordinates %s of Bangladesh are rejected", (_side, outside) => {
  const pins = broken(PINS, edit((mock) => (mock.features[0].geometry.coordinates = outside)));
  const detail = broken(DETAIL, edit((mock) => (mock.coordinates = outside)));

  expect(validateMocks(pins)).toContainEqual(violation("c3", PINS));
  expect(validateMocks(detail)).toContainEqual(violation("c3", DETAIL));
});

test.each([
  [PINS, "a pin", (mock: Mock) => (mock.features[0].properties.district_id = "BD9999")],
  [PINS, "the metadata", (mock: Mock) => (mock.metadata.district_id = "BD9999")],
  [DETAIL, "the detail", (mock: Mock) => (mock.district_id = "BD9999")],
])("c4 %s: an unknown district_id on %s is rejected", (file, _where, change) => {
  const dir = broken(file, edit(change));

  expect(validateMocks(dir)).toContainEqual(violation("c4", file));
});

/** The first record that names an upazila. */
const withUpazila = (mock: Mock) => mock.features?.map((f: Mock) => f.properties).find((p: Mock) => p.upazila_id) ?? mock;

test.each([PINS, DETAIL])("c5 %s: an unknown upazila_id is rejected", (file) => {
  const dir = broken(file, edit((mock) => (withUpazila(mock).upazila_id = "BD99999999")));

  expect(validateMocks(dir)).toContainEqual(violation("c5", file));
});

test.each([PINS, DETAIL])("c5 %s: an upazila outside the record's district is rejected", (file) => {
  const dir = broken(file, edit((mock) => {
    const place = withUpazila(mock);
    place.district_id = place.district_id === "BD3026" ? "BD2015" : "BD3026";
  }));

  expect(validateMocks(dir)).toContainEqual(violation("c5", file));
});

test.each([PINS, DETAIL])("c6 %s: pin_type must be food_poi everywhere", (file) => {
  const dir = broken(file, edit((mock) => ((mock.features?.at(-1).properties ?? mock).pin_type = "news_event")));

  expect(validateMocks(dir)).toContainEqual(violation("c6", file));
});

test.each([
  ["category", "tea_stall", "cafe"],
  ["source", "overture", "osm"],
])("c7 the pins mock must cover every %s", (key, missing, replacement) => {
  const dir = broken(PINS, edit((mock) => {
    for (const { properties } of mock.features) {
      if (properties[key] === missing) properties[key] = replacement;
    }
  }));

  expect(validateMocks(dir)).toContainEqual(
    expect.objectContaining({ rule: "c7", file: PINS, message: expect.stringContaining(missing) }),
  );
});

const WIKIMEDIA = "https://upload.wikimedia.org/wikipedia/commons/a/a0/Example.jpg";

test.each([
  [PINS, "thumbnail_url", (mock: Mock) => (mock.features[0].properties.thumbnail_url = WIKIMEDIA)],
  [DETAIL, "photos[].url", (mock: Mock) => (mock.photos[0].url = WIKIMEDIA)],
  [DETAIL, "photos[].thumb_url", (mock: Mock) => (mock.photos[0].thumb_url = WIKIMEDIA)],
])("c8 %s: %s must not hotlink upload.wikimedia.org", (file, _field, change) => {
  const dir = broken(file, edit(change));

  expect(validateMocks(dir)).toContainEqual(violation("c8", file));
});

// v0.4: a pin badge and the detail card of the same place must agree.
test.each([
  ["view_count", (mock: Mock) => (mock.view_count = mock.view_count + 1)],
  ["rating", (mock: Mock) => (mock.rating = 4.5)],
])("c9 a detail mock whose %s differs from its pin's is rejected", (field, change) => {
  const dir = broken(DETAIL, edit(change));

  expect(validateMocks(dir)).toContainEqual(
    expect.objectContaining({ rule: "c9", file: DETAIL, message: expect.stringContaining(field) }),
  );
});

const REVIEWS = "food_pin_reviews.json";
const SUBMIT = "food_review_submit.json";

test.each([
  [REVIEWS, "a rating above 5", (mock: Mock) => (mock.reviews[0].rating = 6)],
  [REVIEWS, "a UTC timestamp", (mock: Mock) => (mock.reviews[0].created_at = "2026-11-26T08:00:00Z")],
  [SUBMIT, "a review without author_name", (mock: Mock) => delete mock.review.author_name],
  [SUBMIT, "an empty comment", (mock: Mock) => (mock.review.comment = "")],
])("c1 %s: %s fails its own schema", (file, _what, change) => {
  const dir = broken(file, edit(change));

  expect(validateMocks(dir)).toContainEqual(violation("c1", file));
});

// v0.7: each community mock is held to its own schema, not to the place detail's.
test.each([
  ["food_community_posts.json", "a post without its type", (mock: Mock) => delete mock.items[0].type],
  ["food_community_posts.json", "a deleted post that still has a title", (mock: Mock) => (mock.items[3].title = "Old title")],
  ["food_community_posts_mine.json", "a removed post that still has a name", (mock: Mock) => (mock.items[1].author_name = "Rahim")],
  ["food_community_posts_off.json", "an unknown mode", (mock: Mock) => (mock.mode = "closed")],
  ["food_community_post_detail.json", "the mode off", (mock: Mock) => (mock.mode = "off")],
  ["food_community_post_submit.json", "a published post without a title", (mock: Mock) => (mock.post.title = null)],
  ["food_community_replies.json", "a deleted reply", (mock: Mock) => (mock.items[0].state = "deleted")],
  ["food_community_reply_submit.json", "a UTC timestamp", (mock: Mock) => (mock.reply.created_at = "2026-12-16T05:20:00Z")],
  ["food_community_vote.json", "a negative count", (mock: Mock) => (mock.vote_count = -1)],
])("c1 %s: %s fails its own schema", (file, _what, change) => {
  const dir = broken(file, edit(change));

  // Only this file, so a mock that is read as another kind cannot pass this test.
  expect(validateMocks(dir).map((v) => v.file)).toContain(file);
  expect(validateMocks(dir).filter((v) => v.file !== file)).toEqual([]);
});

// v0.9 (spec §7.5): each community-price mock is read as its own kind and held to its own schema. A name that
// starts like a v0.8 mock ("food_place_menu", "food_search") must not be read, and so not pass, as that one.
const V09_KINDS = [
  ["food_place_menu_community.json", "menu_community"],
  ["food_place_menu_community_closed.json", "menu_community"],
  ["food_search_dish_community.json", "search_community"],
  ["food_dish_price_submit.json", "dish_price_submit"],
  ["food_dish_prices_mine.json", "dish_prices_mine"],
  ["food_dish_prices_mine_off.json", "dish_prices_mine"],
] as const;

test.each(V09_KINDS)("c1 %s exists and is read as %s", (file, kind) => {
  expect(existsSync(join(MOCKS, file))).toBe(true);
  expect(mockKind(file)).toBe(kind);
});

test.each([["food_place_menu.json", "menu"], ["food_place_menu_empty.json", "menu"], ["food_search_dish.json", "search"]])(
  "c1 the v0.8 mock %s is still read as %s", (file, kind) => expect(mockKind(file)).toBe(kind),
);

const OTHER_DISH = {
  id: "c0de0001-0000-4000-8000-000000000099", tier: "community", category: "other", name_en: "Soup", name_bn: null, option: null,
  servings: null, price_bdt: 90, observed_on: "2026-12-10", last_confirmed_at: null, confirmations: 0,
  earlier_price_bdt: null, earlier_observed_on: null,
};

test.each([
  ["food_place_menu_community.json", "a community menu without its attribution", (mock: Mock) => delete mock.community.attribution],
  ["food_place_menu_community.json", "a section with no items", (mock: Mock) => (mock.community.sections[0].items = [])],
  ["food_place_menu_community.json", "a dish with both names", (mock: Mock) => (mock.community.sections[0].items[0].name_bn = "কাচ্চি")],
  ["food_place_menu_community.json", "a dish priced 9 taka", (mock: Mock) => (mock.community.sections[0].items[0].price_bdt = 9)],
  ["food_place_menu_community_closed.json", "a closed menu that still has sections", (mock: Mock) => (mock.community.sections = [{ category: "other", items: [{ ...OTHER_DISH }] }])],
  ["food_place_menu_community_closed.json", "accepts_submissions on a closed place", (mock: Mock) => (mock.community.accepts_submissions = true)],
  ["food_search_dish_community.json", "a community dish without confirmations", (mock: Mock) => delete mock.items[1].community_dishes[0].confirmations],
  ["food_search_dish_community.json", "an echo without include_community", (mock: Mock) => delete mock.query.include_community],
  ["food_dish_price_submit.json", "an unknown state", (mock: Mock) => (mock.dish_price.state = "live")],
  ["food_dish_prices_mine.json", "a removed price that still has its name", (mock: Mock) => (mock.items.find((i: Mock) => i.state === "removed").name_en = "Kacchi")],
  ["food_dish_prices_mine_off.json", "items while the mode is off", (mock: Mock) => (mock.items = [{}])],
])("c1 %s: %s fails its own schema", (file, _what, change) => {
  const dir = broken(file, edit(change));

  expect(validateMocks(dir).map((v) => v.file)).toContain(file);
  expect(validateMocks(dir).filter((v) => v.file !== file)).toEqual([]);
});
