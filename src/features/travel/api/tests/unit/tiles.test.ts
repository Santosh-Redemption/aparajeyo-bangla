import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Bbox, snapBboxToZ12 } from "../../tiles";

describe("snapBboxToZ12", () => {
  it("always encloses the input bounding box across Bangladesh regions", () => {
    const samples: readonly Bbox[] = [
      [90.35, 23.7, 90.42, 23.85], // Dhaka
      [91.95, 21.15, 92.15, 21.48], // Cox's Bazar
      [91.85, 24.85, 92.05, 25.12], // Sylhet / Ratargul
      [87.5, 20.0, 89.5, 22.0], // Southwest edge of Bangladesh bounds
      [91.5, 25.0, 93.5, 27.0], // Northeast edge of Bangladesh bounds
    ];

    for (const bbox of samples) {
      const snapped = snapBboxToZ12(bbox);
      assert.ok(snapped.minLng <= bbox[0], `minLng ${snapped.minLng} > ${bbox[0]}`);
      assert.ok(snapped.minLat <= bbox[1], `minLat ${snapped.minLat} > ${bbox[1]}`);
      assert.ok(snapped.maxLng >= bbox[2], `maxLng ${snapped.maxLng} < ${bbox[2]}`);
      assert.ok(snapped.maxLat >= bbox[3], `maxLat ${snapped.maxLat} < ${bbox[3]}`);
      assert.ok(snapped.x0 <= snapped.x1);
      assert.ok(snapped.y0 <= snapped.y1);
      assert.match(snapped.tileKey, /^z12:\d+-\d+:\d+-\d+$/);
    }
  });

  it("assigns the exact same tileKey to slightly shifted boxes inside the same z12 tile", () => {
    const first = snapBboxToZ12([90.37, 23.72, 90.39, 23.74]);
    const second = snapBboxToZ12([90.375, 23.725, 90.385, 23.735]);
    assert.equal(first.tileKey, second.tileKey);
    assert.equal(first.minLng, second.minLng);
    assert.equal(first.maxLng, second.maxLng);
    assert.equal(first.minLat, second.minLat);
    assert.equal(first.maxLat, second.maxLat);
  });

  it("matches outward expansion when coordinates align exactly with tile edges", () => {
    // Column x=3072 at z12 is (3072/4096)*360 - 180 = 90.0 degrees exact.
    const snapped = snapBboxToZ12([90.0, 23.0, 90.05, 23.05]);
    assert.equal(snapped.minLng, 90.0);
    assert.ok(snapped.maxLng > 90.05);
  });

  it("throws RangeError on inverted or non-finite bounding boxes", () => {
    assert.throws(() => snapBboxToZ12([91.0, 23.0, 90.0, 24.0]), RangeError);
    assert.throws(() => snapBboxToZ12([90.0, 24.0, 91.0, 23.0]), RangeError);
    assert.throws(() => snapBboxToZ12([90.0, 23.0, 90.0, 24.0]), RangeError);
    assert.throws(() => snapBboxToZ12([Number.NaN, 23.0, 91.0, 24.0]), RangeError);
  });
});
