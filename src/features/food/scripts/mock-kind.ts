// Which contract response a mock file holds, from its name. Shared by validate-mocks and mocks-to-seed.
import {
  FoodPinDetailSchema,
  FoodPinsFeatureCollectionSchema,
  FoodReviewsResponseSchema,
  FoodSearchResponseSchema,
  SubmitFoodReviewResponseSchema,
} from "../contract/schemas";

export type MockKind = "pins" | "detail" | "reviews" | "review_submit" | "search";

export function mockKind(file: string): MockKind {
  if (file.endsWith(".geojson.json")) return "pins";
  if (file.startsWith("food_pin_reviews")) return "reviews";
  if (file.startsWith("food_review_submit")) return "review_submit";
  if (file.startsWith("food_search")) return "search";
  return "detail";
}

export const SCHEMA_OF_KIND = {
  pins: FoodPinsFeatureCollectionSchema,
  detail: FoodPinDetailSchema,
  reviews: FoodReviewsResponseSchema,
  review_submit: SubmitFoodReviewResponseSchema,
  search: FoodSearchResponseSchema,
} as const;

/** Pins and detail mocks describe places; only they are subject to the place rules (c2-c8) and seeded. */
export const describesPlaces = (kind: MockKind) => kind === "pins" || kind === "detail";
