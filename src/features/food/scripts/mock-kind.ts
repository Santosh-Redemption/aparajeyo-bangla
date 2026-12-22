// Which contract response a mock file holds, from its name. Shared by validate-mocks and mocks-to-seed.
import {
  CommunityPostDetailSchema,
  CommunityPostResponseSchema,
  CommunityPostsResponseSchema,
  CommunityRepliesResponseSchema,
  CommunityReplyResponseSchema,
  CommunityVoteResponseSchema,
  DishPriceResponseSchema,
  FoodPlaceMenuCommunityResponseSchema,
  FoodSearchCommunityResponseSchema,
  OwnDishPricesResponseSchema,
  FoodPinDetailSchema,
  FoodPinsFeatureCollectionSchema,
  FoodPlaceMenuResponseSchema,
  FoodReviewsResponseSchema,
  FoodSearchResponseSchema,
  SubmitFoodReviewResponseSchema,
} from "../contract/schemas";

export type MockKind =
  | "pins" | "detail" | "reviews" | "review_submit" | "search" | "menu" | CommunityMockKind | DishPriceMockKind;
// v0.9. Their names start like a v0.8 mock's, so mockKind() must test them first.
type DishPriceMockKind = "menu_community" | "search_community" | "dish_price_submit" | "dish_prices_mine";
type CommunityMockKind =
  | "community_posts" | "community_post_detail" | "community_post_submit"
  | "community_replies" | "community_reply_submit" | "community_vote";

export function mockKind(file: string): MockKind {
  if (file.endsWith(".geojson.json")) return "pins";
  if (file.startsWith("food_pin_reviews")) return "reviews";
  if (file.startsWith("food_review_submit")) return "review_submit";
  if (file.startsWith("food_search_dish_community")) return "search_community";
  if (file.startsWith("food_search")) return "search";
  // v0.8: a place's menus; not a place itself, so neither checked by the place rules nor seeded.
  if (file.startsWith("food_place_menu_community")) return "menu_community";
  if (file.startsWith("food_place_menu")) return "menu";
  if (file.startsWith("food_dish_price_submit")) return "dish_price_submit";
  if (file.startsWith("food_dish_prices_mine")) return "dish_prices_mine";
  // v0.7. "posts" is the list, so it is tested apart from the two "post_" kinds.
  if (file.startsWith("food_community_posts")) return "community_posts";
  if (file.startsWith("food_community_post_detail")) return "community_post_detail";
  if (file.startsWith("food_community_post_submit")) return "community_post_submit";
  if (file.startsWith("food_community_replies")) return "community_replies";
  if (file.startsWith("food_community_reply_submit")) return "community_reply_submit";
  if (file.startsWith("food_community_vote")) return "community_vote";
  return "detail";
}

export const SCHEMA_OF_KIND = {
  pins: FoodPinsFeatureCollectionSchema,
  detail: FoodPinDetailSchema,
  reviews: FoodReviewsResponseSchema,
  review_submit: SubmitFoodReviewResponseSchema,
  search: FoodSearchResponseSchema,
  menu: FoodPlaceMenuResponseSchema,
  menu_community: FoodPlaceMenuCommunityResponseSchema,
  search_community: FoodSearchCommunityResponseSchema,
  dish_price_submit: DishPriceResponseSchema,
  dish_prices_mine: OwnDishPricesResponseSchema,
  community_posts: CommunityPostsResponseSchema,
  community_post_detail: CommunityPostDetailSchema,
  community_post_submit: CommunityPostResponseSchema,
  community_replies: CommunityRepliesResponseSchema,
  community_reply_submit: CommunityReplyResponseSchema,
  community_vote: CommunityVoteResponseSchema,
} as const;

/** Pins and detail mocks describe places; only they are subject to the place rules (c2-c8) and seeded. */
export const describesPlaces = (kind: MockKind) => kind === "pins" || kind === "detail";
