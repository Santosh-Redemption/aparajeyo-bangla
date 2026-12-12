import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PINS_LIMIT_MAX,
  PINS_LIMIT_MIN,
  TRAVEL_CATEGORIES,
  TRAVEL_PIN_SORTS,
  TRAVEL_SEASONS,
} from "../../../contract/enums";
import {
  getTravelApiBaseUrl,
  getTravelDeepLink,
  getTravelDisplayName,
  getTravelYouTubeEmbedUrl,
  TRAVEL_CATEGORY_LABELS,
  TRAVEL_OVERLAY_SPEC,
  TRAVEL_SEASON_LABELS,
} from "../../../constants";
import * as travelBarrel from "../../../index";

describe("Travel constants & overlay spec", () => {
  it("provides complete bilingual EN/BN labels for all closed TravelCategory and TravelSeason enums", () => {
    assert.deepEqual(
      Object.keys(TRAVEL_CATEGORY_LABELS).sort(),
      [...TRAVEL_CATEGORIES].sort(),
    );
    for (const cat of TRAVEL_CATEGORIES) {
      assert.ok(TRAVEL_CATEGORY_LABELS[cat].en.trim().length > 0);
      assert.ok(TRAVEL_CATEGORY_LABELS[cat].bn.trim().length > 0);
    }

    assert.deepEqual(
      Object.keys(TRAVEL_SEASON_LABELS).sort(),
      [...TRAVEL_SEASONS].sort(),
    );
    for (const season of TRAVEL_SEASONS) {
      assert.ok(TRAVEL_SEASON_LABELS[season].en.trim().length > 0);
      assert.ok(TRAVEL_SEASON_LABELS[season].bn.trim().length > 0);
    }

    assert.equal(TRAVEL_OVERLAY_SPEC.id, "travel");
    assert.equal(TRAVEL_OVERLAY_SPEC.pinType, "travel_poi");
    assert.equal(TRAVEL_OVERLAY_SPEC.timeBinding, "none");
    assert.equal(TRAVEL_OVERLAY_SPEC.defaultDevPort, 8004);
  });

  it("resolves getTravelApiBaseUrl cleanly in dev and fails fast in production when unset", () => {
    assert.equal(
      getTravelApiBaseUrl({ NODE_ENV: "development" }),
      "http://localhost:8004",
    );
    assert.equal(
      getTravelApiBaseUrl({
        NODE_ENV: "production",
        NEXT_PUBLIC_TRAVEL_API_BASE_URL: " https://api.aparajeyo.com/// ",
      }),
      "https://api.aparajeyo.com",
    );
    assert.throws(
      () => getTravelApiBaseUrl({ NODE_ENV: "production" }),
      /NEXT_PUBLIC_TRAVEL_API_BASE_URL/,
    );
    assert.throws(
      () =>
        getTravelApiBaseUrl({
          NODE_ENV: "production",
          NEXT_PUBLIC_TRAVEL_API_BASE_URL: "   ",
        }),
      /NEXT_PUBLIC_TRAVEL_API_BASE_URL/,
    );
  });

  it("formats display names, map deep links, and privacy-enhanced YouTube nocookie embed URLs", () => {
    assert.equal(
      getTravelDisplayName({ name_en: "Lalbagh Fort", name_bn: "লালবাগ কেল্লা" }, "en"),
      "Lalbagh Fort",
    );
    assert.equal(
      getTravelDisplayName({ name_en: "Lalbagh Fort", name_bn: "লালবাগ কেল্লা" }, "bn"),
      "লালবাগ কেল্লা",
    );
    assert.equal(
      getTravelDisplayName({ name_en: null, name_bn: "রাতারগুল" }, "en"),
      "রাতারগুল",
    );
    assert.equal(
      getTravelDisplayName({ name_en: "Cox's Bazar", name_bn: null }, "bn"),
      "Cox's Bazar",
    );
    assert.equal(getTravelDisplayName({ name_en: null, name_bn: null }, "en"), "");

    assert.equal(getTravelDeepLink(), "/?overlay=travel");
    assert.equal(
      getTravelDeepLink({ districtId: "BD6091" }),
      "/?overlay=travel&district=BD6091",
    );
    assert.equal(
      getTravelDeepLink({
        districtId: "BD3026",
        pinId: "7a7e1001-0000-4000-8000-000000000001",
      }),
      "/?overlay=travel&district=BD3026&pin=7a7e1001-0000-4000-8000-000000000001",
    );

    assert.equal(
      getTravelYouTubeEmbedUrl("dQw4w9WgXcQ"),
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );
    assert.equal(
      getTravelYouTubeEmbedUrl("dQw4w9WgXcQ", 45.9),
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=45",
    );
    assert.equal(
      getTravelYouTubeEmbedUrl("dQw4w9WgXcQ", 0),
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );
    assert.throws(() => getTravelYouTubeEmbedUrl("short"), /Invalid YouTube/);
    assert.throws(
      () => getTravelYouTubeEmbedUrl("dQw4w9WgX?x=1"),
      /Invalid YouTube/,
    );
  });

  it("exposes expected public API from the @/features/travel barrel", () => {
    assert.deepEqual(travelBarrel.TRAVEL_PIN_SORTS, TRAVEL_PIN_SORTS);
    assert.equal(travelBarrel.PINS_LIMIT_MIN, PINS_LIMIT_MIN);
    assert.equal(travelBarrel.PINS_LIMIT_MAX, PINS_LIMIT_MAX);

    const svc = travelBarrel.createTravelService({
      baseUrl: "http://travel.example.test",
    });
    assert.deepEqual(Object.keys(svc).sort(), [
      "clearCache",
      "getTravelPinDetail",
      "getTravelPins",
      "recordTravelPinView",
      "searchTravelPlaces",
    ]);
  });
});
