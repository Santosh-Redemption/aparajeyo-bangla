import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  PLACE_SOURCES,
  TRAVEL_CATEGORIES,
  TRAVEL_ERROR_CODES,
  TRAVEL_PHOTO_SOURCES,
  TRAVEL_PIN_SORTS,
  TRAVEL_SEARCH_SORTS,
  TRAVEL_SEASONS,
} from "../../../contract/enums";

const TravelEnumsJsonSchema = z.object({
  categories: z.array(z.string()),
  seasons: z.array(z.string()),
  place_sources: z.array(z.string()),
  photo_sources: z.array(z.string()),
  pin_sorts: z.array(z.string()),
  search_sorts: z.array(z.string()),
  error_codes: z.array(z.string()),
});

const ENUMS_JSON_PATH = fileURLToPath(
  new URL("../../../contract/travel_enums.json", import.meta.url),
);

describe("travel_enums.json <-> contract/enums.ts 1-to-1 parity", () => {
  const raw: unknown = JSON.parse(readFileSync(ENUMS_JSON_PATH, "utf8"));
  const json = TravelEnumsJsonSchema.parse(raw);

  it("categories match exactly in values and order", () => {
    assert.deepEqual(json.categories, [...TRAVEL_CATEGORIES]);
    assert.equal(new Set(TRAVEL_CATEGORIES).size, 10);
  });

  it("seasons match exactly in values and order", () => {
    assert.deepEqual(json.seasons, [...TRAVEL_SEASONS]);
    assert.equal(new Set(TRAVEL_SEASONS).size, 4);
  });

  it("place_sources match exactly in values and order", () => {
    assert.deepEqual(json.place_sources, [...PLACE_SOURCES]);
  });

  it("photo_sources match exactly in values and order", () => {
    assert.deepEqual(json.photo_sources, [...TRAVEL_PHOTO_SOURCES]);
  });

  it("pin_sorts match exactly in values and order", () => {
    assert.deepEqual(json.pin_sorts, [...TRAVEL_PIN_SORTS]);
  });

  it("search_sorts match exactly in values and order", () => {
    assert.deepEqual(json.search_sorts, [...TRAVEL_SEARCH_SORTS]);
  });

  it("error_codes match exactly in values and order", () => {
    assert.deepEqual(json.error_codes, [...TRAVEL_ERROR_CODES]);
    assert.equal(new Set(TRAVEL_ERROR_CODES).size, 11);
  });
});
