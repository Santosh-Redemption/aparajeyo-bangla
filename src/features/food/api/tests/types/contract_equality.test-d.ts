// Zero drift (Guide §7.2): each contract type is exactly the type its zod schema produces.
import { expectTypeOf, test } from "vitest";
import type { z } from "zod";
import type * as enums from "../../../contract/enums";
import type * as schemas from "../../../contract/schemas";
import type * as contract from "../../../types";

test("FoodPinProperties", () => {
  expectTypeOf<z.infer<typeof schemas.FoodPinPropertiesSchema>>().toEqualTypeOf<contract.FoodPinProperties>();
});

test("FoodPinFeature", () => {
  expectTypeOf<z.infer<typeof schemas.FoodPinFeatureSchema>>().toEqualTypeOf<contract.FoodPinFeature>();
});

test("FoodPinsMetadata", () => {
  expectTypeOf<z.infer<typeof schemas.FoodPinsMetadataSchema>>().toEqualTypeOf<contract.FoodPinsMetadata>();
});

test("FoodPinsFeatureCollection", () => {
  expectTypeOf<z.infer<typeof schemas.FoodPinsFeatureCollectionSchema>>().toEqualTypeOf<contract.FoodPinsFeatureCollection>();
});

test("FoodPhotoCredit", () => {
  expectTypeOf<z.infer<typeof schemas.FoodPhotoCreditSchema>>().toEqualTypeOf<contract.FoodPhotoCredit>();
});

test("FoodPhoto", () => {
  expectTypeOf<z.infer<typeof schemas.FoodPhotoSchema>>().toEqualTypeOf<contract.FoodPhoto>();
});

test("FoodVideo", () => {
  expectTypeOf<z.infer<typeof schemas.FoodVideoSchema>>().toEqualTypeOf<contract.FoodVideo>();
});

test("OsmAttribution", () => {
  expectTypeOf<z.infer<typeof schemas.OsmAttributionSchema>>().toEqualTypeOf<contract.OsmAttribution>();
});

test("Attribution (v0.6)", () => {
  expectTypeOf<z.infer<typeof schemas.AttributionSchema>>().toEqualTypeOf<contract.Attribution>();
});

test("SourceLicense (v0.6)", () => {
  expectTypeOf<z.infer<typeof schemas.SourceLicenseSchema>>().toEqualTypeOf<contract.SourceLicense>();
});

test("FoodLicensesResponse (v0.6)", () => {
  expectTypeOf<z.infer<typeof schemas.FoodLicensesResponseSchema>>().toEqualTypeOf<contract.FoodLicensesResponse>();
});

test("FoodPinDetail", () => {
  expectTypeOf<z.infer<typeof schemas.FoodPinDetailSchema>>().toEqualTypeOf<contract.FoodPinDetail>();
});

test("ApiErrorResponse", () => {
  expectTypeOf<z.infer<typeof schemas.ApiErrorResponseSchema>>().toEqualTypeOf<contract.ApiErrorResponse>();
});

test("FoodReview", () => {
  expectTypeOf<z.infer<typeof schemas.FoodReviewSchema>>().toEqualTypeOf<contract.FoodReview>();
});

test("FoodReviewsResponse", () => {
  expectTypeOf<z.infer<typeof schemas.FoodReviewsResponseSchema>>().toEqualTypeOf<contract.FoodReviewsResponse>();
});

test("SubmitFoodReviewInput", () => {
  expectTypeOf<z.input<typeof schemas.SubmitFoodReviewInputSchema>>().toEqualTypeOf<contract.SubmitFoodReviewInput>();
});

test("SubmitFoodReviewResponse", () => {
  expectTypeOf<z.infer<typeof schemas.SubmitFoodReviewResponseSchema>>().toEqualTypeOf<contract.SubmitFoodReviewResponse>();
});

test("FoodReviewStatus", () => {
  expectTypeOf<z.infer<typeof schemas.FoodReviewStatusSchema>>().toEqualTypeOf<contract.FoodReviewStatus>();
});

test("FoodPinSort", () => {
  expectTypeOf<(typeof enums.FOOD_PIN_SORTS)[number]>().toEqualTypeOf<contract.FoodPinSort>();
  expectTypeOf<contract.FoodPinsQueryParams["sort"]>().toEqualTypeOf<contract.FoodPinSort | undefined>();
  expectTypeOf<contract.FoodPinsQueryParams["limit"]>().toEqualTypeOf<number | undefined>();
});

test("FoodSearchSort", () => {
  expectTypeOf<(typeof enums.FOOD_SEARCH_SORTS)[number]>().toEqualTypeOf<contract.FoodSearchSort>();
});

test("FoodSearchEcho", () => {
  expectTypeOf<z.infer<typeof schemas.FoodSearchEchoSchema>>().toEqualTypeOf<contract.FoodSearchEcho>();
});

test("FoodSearchItem", () => {
  expectTypeOf<z.infer<typeof schemas.FoodSearchItemSchema>>().toEqualTypeOf<contract.FoodSearchItem>();
});

test("FoodSearchResponse", () => {
  expectTypeOf<z.infer<typeof schemas.FoodSearchResponseSchema>>().toEqualTypeOf<contract.FoodSearchResponse>();
});

// District community (v0.7, Proposed).

test("community enums", () => {
  expectTypeOf<(typeof enums.COMMUNITY_MODES)[number]>().toEqualTypeOf<contract.CommunityMode>();
  expectTypeOf<(typeof enums.COMMUNITY_POST_TYPES)[number]>().toEqualTypeOf<contract.CommunityPostType>();
  expectTypeOf<(typeof enums.COMMUNITY_POST_SORTS)[number]>().toEqualTypeOf<contract.CommunityPostSort>();
  expectTypeOf<(typeof enums.COMMUNITY_ITEM_STATES)[number]>().toEqualTypeOf<contract.CommunityItemState>();
  expectTypeOf<(typeof enums.COMMUNITY_REPORT_REASONS)[number]>().toEqualTypeOf<contract.CommunityReportReason>();
  expectTypeOf<(typeof enums.COMMUNITY_ERROR_CODES)[number]>().toEqualTypeOf<contract.CommunityErrorCode>();
});

test("CommunityPlaceCard", () => {
  expectTypeOf<z.infer<typeof schemas.CommunityPlaceCardSchema>>().toEqualTypeOf<contract.CommunityPlaceCard>();
});

test("CommunityPost", () => {
  expectTypeOf<z.infer<typeof schemas.CommunityPostSchema>>().toEqualTypeOf<contract.CommunityPost>();
});

test("CommunityReply", () => {
  expectTypeOf<z.infer<typeof schemas.CommunityReplySchema>>().toEqualTypeOf<contract.CommunityReply>();
});

test("CommunityPostsResponse", () => {
  expectTypeOf<z.infer<typeof schemas.CommunityPostsResponseSchema>>().toEqualTypeOf<contract.CommunityPostsResponse>();
});

test("CommunityRepliesResponse", () => {
  expectTypeOf<z.infer<typeof schemas.CommunityRepliesResponseSchema>>().toEqualTypeOf<contract.CommunityRepliesResponse>();
});

test("CommunityPostDetail", () => {
  expectTypeOf<z.infer<typeof schemas.CommunityPostDetailSchema>>().toEqualTypeOf<contract.CommunityPostDetail>();
});

test("CreateCommunityPostInput", () => {
  expectTypeOf<z.input<typeof schemas.CreateCommunityPostInputSchema>>()
    .toEqualTypeOf<contract.CreateCommunityPostInput>();
});

test("CreateCommunityReplyInput", () => {
  expectTypeOf<z.input<typeof schemas.CreateCommunityReplyInputSchema>>()
    .toEqualTypeOf<contract.CreateCommunityReplyInput>();
});

test("UpdateCommunityPostInput", () => {
  expectTypeOf<z.input<typeof schemas.UpdateCommunityPostInputSchema>>()
    .toEqualTypeOf<contract.UpdateCommunityPostInput>();
});

test("UpdateCommunityReplyInput", () => {
  expectTypeOf<z.input<typeof schemas.UpdateCommunityReplyInputSchema>>()
    .toEqualTypeOf<contract.UpdateCommunityReplyInput>();
});

test("ReportCommunityItemInput", () => {
  expectTypeOf<z.input<typeof schemas.ReportCommunityItemInputSchema>>().toEqualTypeOf<contract.ReportCommunityItemInput>();
});

test("CommunityPostResponse", () => {
  expectTypeOf<z.infer<typeof schemas.CommunityPostResponseSchema>>().toEqualTypeOf<contract.CommunityPostResponse>();
});

test("CommunityReplyResponse", () => {
  expectTypeOf<z.infer<typeof schemas.CommunityReplyResponseSchema>>().toEqualTypeOf<contract.CommunityReplyResponse>();
});

test("CommunityVoteResponse", () => {
  expectTypeOf<z.infer<typeof schemas.CommunityVoteResponseSchema>>().toEqualTypeOf<contract.CommunityVoteResponse>();
});

test("CommunityApiErrorResponse", () => {
  expectTypeOf<z.infer<typeof schemas.CommunityApiErrorResponseSchema>>()
    .toEqualTypeOf<contract.CommunityApiErrorResponse>();
});

// v0.8 (contract §13): place menus and dish search.
test("menu schema types equal contract types", () => {
  expectTypeOf<z.infer<typeof schemas.MenuAttributionSchema>>().toEqualTypeOf<contract.MenuAttribution>();
  expectTypeOf<z.infer<typeof schemas.FoodMenuItemSchema>>().toEqualTypeOf<contract.FoodMenuItem>();
  expectTypeOf<z.infer<typeof schemas.FoodMenuSectionSchema>>().toEqualTypeOf<contract.FoodMenuSection>();
  expectTypeOf<z.infer<typeof schemas.FoodMenuSchema>>().toEqualTypeOf<contract.FoodMenu>();
  expectTypeOf<z.infer<typeof schemas.FoodPlaceMenuResponseSchema>>().toEqualTypeOf<contract.FoodPlaceMenuResponse>();
  expectTypeOf<z.infer<typeof schemas.FoodMatchedDishSchema>>().toEqualTypeOf<contract.FoodMatchedDish>();
  expectTypeOf<(typeof enums.MENU_SCOPES)[number]>().toEqualTypeOf<contract.MenuScope>();
  expectTypeOf<(typeof enums.MENU_SOURCE_STATUSES)[number]>().toEqualTypeOf<contract.MenuSourceStatus>();
  expectTypeOf<(typeof enums.MENU_LINK_RULES)[number]>().toEqualTypeOf<contract.MenuLinkRule>();
});

// v0.9 (contract §2.9): community dish prices.
test("community dish price schema types equal contract types", () => {
  expectTypeOf<z.infer<typeof schemas.CommunityMenuAttributionSchema>>().toEqualTypeOf<contract.CommunityMenuAttribution>();
  expectTypeOf<z.infer<typeof schemas.FoodCommunityDishSchema>>().toEqualTypeOf<contract.FoodCommunityDish>();
  expectTypeOf<z.infer<typeof schemas.FoodCommunityMenuSectionSchema>>().toEqualTypeOf<contract.FoodCommunityMenuSection>();
  expectTypeOf<z.infer<typeof schemas.FoodCommunityMenuSchema>>().toEqualTypeOf<contract.FoodCommunityMenu>();
  expectTypeOf<z.infer<typeof schemas.FoodCommunityMatchedDishSchema>>().toEqualTypeOf<contract.FoodCommunityMatchedDish>();
  expectTypeOf<z.infer<typeof schemas.FoodSearchItemSchema>>().toEqualTypeOf<contract.FoodSearchItem>();
  expectTypeOf<z.infer<typeof schemas.FoodSearchEchoSchema>>().toEqualTypeOf<contract.FoodSearchEcho>();
  expectTypeOf<z.infer<typeof schemas.FoodPlaceMenuResponseSchema>>().toEqualTypeOf<contract.FoodPlaceMenuResponse>();
  expectTypeOf<z.input<typeof schemas.CreateDishPriceInputSchema>>().toEqualTypeOf<contract.CreateDishPriceInput>();
  expectTypeOf<z.infer<typeof schemas.OwnDishPriceSchema>>().toEqualTypeOf<contract.OwnDishPrice>();
  expectTypeOf<z.infer<typeof schemas.DishPriceResponseSchema>>().toEqualTypeOf<contract.DishPriceResponse>();
  expectTypeOf<z.infer<typeof schemas.OwnDishPricesResponseSchema>>().toEqualTypeOf<contract.OwnDishPricesResponse>();
  expectTypeOf<z.infer<typeof schemas.ConfirmDishPriceResponseSchema>>().toEqualTypeOf<contract.ConfirmDishPriceResponse>();
  expectTypeOf<z.input<typeof schemas.ReportDishPriceInputSchema>>().toEqualTypeOf<contract.ReportDishPriceInput>();
  expectTypeOf<(typeof enums.MENU_TIERS)[number]>().toEqualTypeOf<contract.MenuTier>();
  expectTypeOf<(typeof enums.COMMUNITY_MENUS_MODES)[number]>().toEqualTypeOf<contract.CommunityMenusMode>();
  expectTypeOf<(typeof enums.DISH_CATEGORIES)[number]>().toEqualTypeOf<contract.DishCategory>();
  expectTypeOf<(typeof enums.DISH_PRICE_REPORT_REASONS)[number]>().toEqualTypeOf<contract.DishPriceReportReason>();
  expectTypeOf<(typeof enums.DISH_PRICE_STATES)[number]>().toEqualTypeOf<contract.DishPriceState>();
  expectTypeOf<(typeof enums.DISH_PRICE_ERROR_CODES)[number]>().toEqualTypeOf<contract.DishPriceErrorCode>();
});
