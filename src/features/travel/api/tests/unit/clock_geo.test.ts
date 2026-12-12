import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatDhakaDate, formatDhakaIso } from "../../clock";
import { loadGeoDirectory } from "../../geo";

describe("clock (Asia/Dhaka +06:00)", () => {
  it("formats UTC timestamps into strict +06:00 ISO and calendar dates", () => {
    // 20:30 UTC rolls over into 02:30 next calendar day in Asia/Dhaka (+06:00).
    const instant = new Date("2026-12-01T20:30:05.000Z");
    assert.equal(formatDhakaDate(instant), "2026-12-02");
    assert.equal(formatDhakaIso(instant), "2026-12-02T02:30:05+06:00");
  });

  it("handles noon UTC cleanly within the same calendar day", () => {
    const instant = new Date("2026-03-09T08:00:00.000Z");
    assert.equal(formatDhakaDate(instant), "2026-03-09");
    assert.equal(formatDhakaIso(instant), "2026-03-09T14:00:00+06:00");
  });

  it("throws RangeError for an Invalid Date", () => {
    assert.throws(() => formatDhakaDate(new Date("not-a-date")), RangeError);
    assert.throws(() => formatDhakaIso(new Date("not-a-date")), RangeError);
  });
});

describe("GeoDirectory (HDX COD-AB v03)", () => {
  const geo = loadGeoDirectory();

  it("loads all 64 districts and 507 ADM3 units after verifying SHA-256", () => {
    assert.equal(geo.districtCount, 64);
    assert.equal(geo.upazilaCount, 507);
  });

  it("resolves known Bangladesh districts, upazilas, and parent ownership", () => {
    assert.equal(geo.hasDistrict("BD2022"), true);
    assert.equal(geo.getDistrict("BD2022")?.name_en, "Cox's Bazar");
    assert.equal(geo.hasDistrict("BD9999"), false);

    assert.equal(geo.hasUpazila("BD60910041"), true);
    assert.equal(geo.getUpazila("BD60910041")?.district_id, "BD6091");
    assert.equal(geo.isUpazilaInDistrict("BD60910041", "BD6091"), true);
    assert.equal(geo.isUpazilaInDistrict("BD60910041", "BD3026"), false);
  });
});
