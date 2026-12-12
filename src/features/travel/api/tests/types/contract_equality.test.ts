import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { z } from "zod";
import type {
  ApiErrorResponseSchema,
  LngLatSchema,
  OsmAttributionSchema,
  PlaceSourceSchema,
  TravelCategorySchema,
  TravelErrorCodeSchema,
  TravelPhotoCreditSchema,
  TravelPhotoSchema,
  TravelPhotoSourceSchema,
  TravelPinDetailSchema,
  TravelPinFeatureSchema,
  TravelPinPropertiesSchema,
  TravelPinsFeatureCollectionSchema,
  TravelPinsMetadataSchema,
  TravelPinSortSchema,
  TravelSearchEchoSchema,
  TravelSearchItemSchema,
  TravelSearchResponseSchema,
  TravelSearchSortSchema,
  TravelSeasonSchema,
  TravelVideoSchema,
} from "../../../contract/schemas";
import type {
  ApiErrorResponse,
  LngLat,
  OsmAttribution,
  PlaceSource,
  TravelCategory,
  TravelErrorCode,
  TravelPhoto,
  TravelPhotoCredit,
  TravelPhotoSource,
  TravelPinDetail,
  TravelPinFeature,
  TravelPinProperties,
  TravelPinsFeatureCollection,
  TravelPinsMetadata,
  TravelPinSort,
  TravelSearchEcho,
  TravelSearchItem,
  TravelSearchResponse,
  TravelSearchSort,
  TravelSeason,
  TravelVideo,
} from "../../../types";

/**
 * Bidirectional exact type equality check enforced at compile time by `tsc --noEmit`.
 * Evaluates to `true` if and only if A and B are structurally identical (including
 * optionality and readonly modifiers); otherwise evaluates to `false` and fails
 * `AssertExactEqual<A, B>` at compile time.
 */
type IsExactEqual<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

function assertExactEqual<A, B>(_exact: IsExactEqual<A, B> extends true ? true : never): boolean {
  return _exact;
}

describe("contract compile-time type equality (schemas vs types.ts)", () => {
  it("all enum, primitive, and payload Zod schemas match types.ts exactly", () => {
    const checks = [
      assertExactEqual<z.infer<typeof LngLatSchema>, LngLat>(true),
      assertExactEqual<z.infer<typeof TravelCategorySchema>, TravelCategory>(true),
      assertExactEqual<z.infer<typeof TravelSeasonSchema>, TravelSeason>(true),
      assertExactEqual<z.infer<typeof PlaceSourceSchema>, PlaceSource>(true),
      assertExactEqual<z.infer<typeof TravelPhotoSourceSchema>, TravelPhotoSource>(true),
      assertExactEqual<z.infer<typeof TravelPinSortSchema>, TravelPinSort>(true),
      assertExactEqual<z.infer<typeof TravelSearchSortSchema>, TravelSearchSort>(true),
      assertExactEqual<z.infer<typeof TravelErrorCodeSchema>, TravelErrorCode>(true),
      assertExactEqual<z.infer<typeof TravelPinPropertiesSchema>, TravelPinProperties>(true),
      assertExactEqual<z.infer<typeof TravelPinFeatureSchema>, TravelPinFeature>(true),
      assertExactEqual<z.infer<typeof TravelPinsMetadataSchema>, TravelPinsMetadata>(true),
      assertExactEqual<
        z.infer<typeof TravelPinsFeatureCollectionSchema>,
        TravelPinsFeatureCollection
      >(true),
      assertExactEqual<z.infer<typeof TravelPhotoCreditSchema>, TravelPhotoCredit>(true),
      assertExactEqual<z.infer<typeof TravelPhotoSchema>, TravelPhoto>(true),
      assertExactEqual<z.infer<typeof TravelVideoSchema>, TravelVideo>(true),
      assertExactEqual<z.infer<typeof OsmAttributionSchema>, OsmAttribution>(true),
      assertExactEqual<z.infer<typeof TravelPinDetailSchema>, TravelPinDetail>(true),
      assertExactEqual<z.infer<typeof TravelSearchEchoSchema>, TravelSearchEcho>(true),
      assertExactEqual<z.infer<typeof TravelSearchItemSchema>, TravelSearchItem>(true),
      assertExactEqual<z.infer<typeof TravelSearchResponseSchema>, TravelSearchResponse>(true),
      assertExactEqual<z.infer<typeof ApiErrorResponseSchema>, ApiErrorResponse>(true),
    ];

    assert.equal(checks.every(Boolean), true);
    assert.equal(checks.length, 21);
  });
});
