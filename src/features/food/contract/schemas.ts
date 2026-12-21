import { z } from "zod";
import {
  COMMUNITY_ERROR_CODES, COMMUNITY_ITEM_STATES, COMMUNITY_MODES, COMMUNITY_NAME_MAX, COMMUNITY_NAME_MIN,
  COMMUNITY_POST_BODY_MAX, COMMUNITY_POST_TYPES, COMMUNITY_REPLY_BODY_MAX, COMMUNITY_REPORT_REASONS, COMMUNITY_TITLE_MAX,
  COMMUNITY_TITLE_MIN,
  FOOD_CATEGORIES, FOOD_CUISINES, FOOD_ERROR_CODES, FOOD_PHOTO_SOURCES, FOOD_REVIEW_RATINGS, FOOD_SEARCH_SORTS,
  MATCHED_DISHES_MAX, MENU_PRICE_MAX, MENU_PRICE_MIN, MENU_SCOPES, PLACE_SOURCES, SEARCH_DISH_MAX, SEARCH_LIMIT_MAX,
  SEARCH_LIMIT_MIN, SEARCH_Q_MAX,
} from "./enums";

const ADM2 = /^BD\d{4}$/;
const ADM3 = /^BD\d{8}$/;
const BST_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?\+06:00$/;
const YT_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YT_CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;

const hasAName = (v: { name_en: string | null; name_bn: string | null }) => v.name_en !== null || v.name_bn !== null;
const NAME_RULE = { message: "at least one of name_en / name_bn must be non-null" };

export const LngLatSchema = z.tuple([z.number().gte(88).lte(93), z.number().gte(20.5).lte(26.8)]);

/** The rounded average of approved reviews, or null when there are none. */
const ReviewAverageSchema = z.number().gte(1).lte(5).nullable();
/** v0.4 (Proposed): on-platform views plus the place's share of its videos' YouTube views; 0 when none. */
const ViewCountSchema = z.number().int().nonnegative();
/** v0.8: a menu price in whole taka. */
const MenuPriceSchema = z.number().int().min(MENU_PRICE_MIN).max(MENU_PRICE_MAX);

export const FoodPinPropertiesSchema = z.object({
  id: z.uuidv4(),
  pin_type: z.literal("food_poi"),
  district_id: z.string().regex(ADM2),
  upazila_id: z.string().regex(ADM3).nullable(),
  name_en: z.string().min(1).nullable(),
  name_bn: z.string().min(1).nullable(),
  category: z.enum(FOOD_CATEGORIES),
  has_video: z.boolean(),
  thumbnail_url: z.url().nullable(),
  source: z.enum(PLACE_SOURCES),
  view_count: ViewCountSchema,
  rating: ReviewAverageSchema,
}).refine(hasAName, NAME_RULE);

export const FoodPinFeatureSchema = z.object({
  type: z.literal("Feature"),
  id: z.uuidv4(),
  geometry: z.object({ type: z.literal("Point"), coordinates: LngLatSchema }),
  properties: FoodPinPropertiesSchema,
}).refine((f) => f.id === f.properties.id, { message: "feature.id must equal properties.id" });

export const FoodPinsMetadataSchema = z.object({
  overlay: z.literal("food"),
  district_id: z.string().regex(ADM2).nullable(),
  total_count: z.number().int().nonnegative(),
  truncated: z.boolean(),
  dataset_version: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  attribution_text: z.string().min(1),
});

export const FoodPinsFeatureCollectionSchema = z.object({
  type: z.literal("FeatureCollection"),
  metadata: FoodPinsMetadataSchema,
  features: z.array(FoodPinFeatureSchema),
}).refine((c) => c.metadata.total_count === c.features.length, { message: "total_count must equal features.length" });

export const FoodPhotoCreditSchema = z.object({
  author: z.string().min(1),
  license: z.string().min(1),
  license_url: z.url(),
  source_page_url: z.url(),
});

export const FoodPhotoSchema = z.object({
  thumb_url: z.url(),
  url: z.url(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  source: z.enum(FOOD_PHOTO_SOURCES),
  credit: FoodPhotoCreditSchema,
});

export const FoodVideoSchema = z.object({
  video_id: z.string().regex(YT_VIDEO_ID),
  title: z.string().min(1),
  channel_id: z.string().regex(YT_CHANNEL_ID),
  channel_title: z.string().min(1),
  published_at: z.string().regex(BST_ISO),
  duration_seconds: z.number().int().nonnegative(),
  start_seconds: z.number().int().nonnegative().nullable(),
});

export const OsmAttributionSchema = z.object({
  text: z.string().min(1),
  url: z.url(),
  license: z.string().min(1),
});

// v0.6 (§11 M6): one credit per source and license a place carries.
export const AttributionSchema = z.object({
  source: z.enum(PLACE_SOURCES),
  text: z.string().min(1),
  url: z.url(),
  license: z.string().min(1),
});

export const FoodPinDetailSchema = z.object({
  id: z.uuidv4(),
  pin_type: z.literal("food_poi"),
  district_id: z.string().regex(ADM2),
  district_name_en: z.string().min(1),
  district_name_bn: z.string().min(1),
  upazila_id: z.string().regex(ADM3).nullable(),
  upazila_name_en: z.string().nullable(),
  upazila_name_bn: z.string().nullable(),
  coordinates: LngLatSchema,
  name_en: z.string().min(1).nullable(),
  name_bn: z.string().min(1).nullable(),
  category: z.enum(FOOD_CATEGORIES),
  cuisines: z.array(z.enum(FOOD_CUISINES)).min(1),
  description_en: z.string().nullable(),
  description_bn: z.string().nullable(),
  address_en: z.string().nullable(),
  address_bn: z.string().nullable(),
  opening_hours: z.string().nullable(),
  phone: z.string().nullable(),
  website: z.string().nullable(),
  photos: z.array(FoodPhotoSchema),
  youtube_video_ids: z.array(z.string().regex(YT_VIDEO_ID)),
  videos: z.array(FoodVideoSchema),
  source: z.enum(PLACE_SOURCES),
  source_id: z.string().min(1),
  osm_attribution: OsmAttributionSchema,
  // v0.6 (§11 M6): the place's own credit first.
  attributions: z.array(AttributionSchema).min(1),
  rating: z.number().nullable(),
  review_count: z.number().int().nonnegative().nullable(),
  view_count: ViewCountSchema,
  updated_at: z.string().regex(BST_ISO),
  // v0.8 (§13): whether GET /api/v1/pins/food/:id/menu would list a menu.
  has_menu: z.boolean(),
  // v0.6 (§11 M2): the requested ID, when it was merged into this place.
  merged_from: z.uuidv4().optional(),
})
  .refine(hasAName, NAME_RULE)
  .refine((d) => d.videos.map((v) => v.video_id).join() === d.youtube_video_ids.join(), {
    message: "videos must match youtube_video_ids order",
  });

// Reviews (contract v0.3, Proposed). Stored in ugc.place_reviews, never in an ODbL table (R13).

export const REVIEW_AUTHOR_MAX = 50;
export const REVIEW_COMMENT_MAX = 500;
export const REVIEWER_TOKEN = /^[A-Za-z0-9_-]{16,128}$/;

const ReviewRatingSchema = z.literal(FOOD_REVIEW_RATINGS);
/** The number of approved reviews, or null when there are none. */
const ReviewCountSchema = z.number().int().positive().nullable();

export const FoodReviewSchema = z.object({
  id: z.uuidv4(),
  place_id: z.uuidv4(),
  author_name: z.string().min(1).max(REVIEW_AUTHOR_MAX),
  rating: ReviewRatingSchema,
  comment: z.string().min(1).max(REVIEW_COMMENT_MAX).nullable(),
  created_at: z.string().regex(BST_ISO),
  updated_at: z.string().regex(BST_ISO),
});

export const FoodReviewsResponseSchema = z.object({
  place_id: z.uuidv4(),
  rating: ReviewAverageSchema,
  review_count: ReviewCountSchema,
  total_count: z.number().int().nonnegative(),
  reviews: z.array(FoodReviewSchema),
  // v0.6 (§11 M2): the requested ID, when it was merged into place_id.
  merged_from: z.uuidv4().optional(),
});

/** The request body. Unknown keys are rejected; text is trimmed before its length is checked. */
export const SubmitFoodReviewInputSchema = z.strictObject({
  rating: ReviewRatingSchema,
  author_name: z.string().trim().max(REVIEW_AUTHOR_MAX).optional(),
  comment: z.string().trim().max(REVIEW_COMMENT_MAX).optional(),
  reviewer_token: z.string().regex(REVIEWER_TOKEN).optional(),
});

/** approved: public now; pending: held for a moderator; rejected: taken down (ugc.place_reviews.status). */
export const FOOD_REVIEW_STATUSES = ["approved", "pending", "rejected"] as const;
export const FoodReviewStatusSchema = z.enum(FOOD_REVIEW_STATUSES);

export const SubmitFoodReviewResponseSchema = z.object({
  review: FoodReviewSchema,
  rating: ReviewAverageSchema,
  review_count: ReviewCountSchema,
  // v0.3.1. Optional for clients of older servers, which treat a missing status as approved.
  status: FoodReviewStatusSchema.optional(),
  // v0.6 (§11 M2): the requested ID, when it was merged into the place the review was stored on.
  merged_from: z.uuidv4().optional(),
});

// Place search (contract v0.5, Proposed).

// v0.8 (§13): a menu item that matched a dish search.
export const FoodMatchedDishSchema = z.object({
  name_en: z.string().min(1).nullable(),
  name_bn: z.string().min(1).nullable(),
  option: z.string().min(1).nullable(),
  servings: z.number().int().min(1).nullable(),
  price_bdt: MenuPriceSchema,
  observed_at: z.string().regex(BST_ISO),
  brand: z.string().min(1),
  prices_may_vary: z.boolean(),
}).refine(hasAName, NAME_RULE);

export const FoodSearchItemSchema = FoodPinPropertiesSchema.safeExtend({
  coordinates: LngLatSchema,
  cuisines: z.array(z.enum(FOOD_CUISINES)),
  score: z.number().gte(0).lte(1).nullable(),
  // v0.8 (§13): only when dish or max_price_bdt was sent.
  matched_dishes: z.array(FoodMatchedDishSchema).max(MATCHED_DISHES_MAX).optional(),
});

export const FoodSearchEchoSchema = z.object({
  q: z.string().min(1).max(SEARCH_Q_MAX).nullable(),
  district_id: z.string().regex(ADM2).nullable(),
  upazila_id: z.string().regex(ADM3).nullable(),
  category: z.array(z.enum(FOOD_CATEGORIES)),
  cuisine: z.array(z.enum(FOOD_CUISINES)),
  sort: z.enum(FOOD_SEARCH_SORTS),
  limit: z.number().int().min(SEARCH_LIMIT_MIN).max(SEARCH_LIMIT_MAX),
  // v0.8 (§13): present only when sent, so a v0.5 echo is unchanged.
  dish: z.string().min(1).max(SEARCH_DISH_MAX).optional(),
  max_price_bdt: MenuPriceSchema.optional(),
});

export const FoodSearchResponseSchema = z.object({
  query: FoodSearchEchoSchema,
  total_count: z.number().int().nonnegative(),
  truncated: z.boolean(),
  dataset_version: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  attribution_text: z.string().min(1),
  items: z.array(FoodSearchItemSchema),
})
  .refine((r) => r.total_count === r.items.length, { message: "total_count must equal items.length" })
  .refine((r) => r.items.length <= r.query.limit, { message: "items must not exceed query.limit" });

// Place menus (contract v0.8, §13, ADR-F15).

export const MenuAttributionSchema = z.object({
  text: z.string().min(1),
  url: z.url(),
  license: z.literal("first-party-facts"),
});

export const FoodMenuItemSchema = z.object({
  category: z.string().min(1).nullable(),
  name_en: z.string().min(1).nullable(),
  name_bn: z.string().min(1).nullable(),
  option: z.string().min(1).nullable(),
  servings: z.number().int().min(1).nullable(),
  price_bdt: MenuPriceSchema,
  observed_at: z.string().regex(BST_ISO),
}).refine(hasAName, NAME_RULE);

export const FoodMenuSectionSchema = z.object({
  category: z.string().min(1).nullable(),
  items: z.array(FoodMenuItemSchema).min(1),
});

export const FoodMenuSchema = z.object({
  menu_source_id: z.string().regex(/^[a-z0-9_]+(:[a-z0-9_]+)?$/),
  brand: z.string().min(1),
  brand_bn: z.string().min(1).nullable(),
  scope: z.enum(MENU_SCOPES),
  outlet_label: z.string().min(1).nullable(),
  prices_may_vary: z.boolean(),
  source_url: z.url(),
  observed_at: z.string().regex(BST_ISO),
  attribution: MenuAttributionSchema,
  sections: z.array(FoodMenuSectionSchema).min(1),
}).refine((m) => (m.scope === "outlet") === (m.outlet_label !== null), {
  message: "outlet_label is set exactly for an outlet menu",
});

export const FoodPlaceMenuResponseSchema = z.object({
  place_id: z.uuidv4(),
  merged_from: z.uuidv4().optional(),
  menus: z.array(FoodMenuSchema),
});

export const ApiErrorResponseSchema = z.object({
  error: z.object({
    code: z.enum(FOOD_ERROR_CODES),
    message: z.string().min(1),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});

// GET /api/v1/food/licenses (contract v0.6, §11 M8).

export const SourceLicenseSchema = z.object({
  source: z.enum(PLACE_SOURCES),
  name: z.string().min(1),
  spdx_id: z.string().min(1).nullable(),
  url: z.url(),
  credit: z.string().min(1),
  license_text: z.string().min(1).nullable(),
  notice_text: z.string().min(1).nullable(),
});

export const FoodLicensesResponseSchema = z.object({
  licenses: z.array(SourceLicenseSchema),
});

// District community (contract v0.7, Proposed). Stored in ugc.community_*, never in an ODbL table (R13).

const CommunityCountSchema = z.number().int().nonnegative();
const CommunityTimeSchema = z.string().regex(BST_ISO);
const CommunityNameSchema = z.string().min(COMMUNITY_NAME_MIN).max(COMMUNITY_NAME_MAX).nullable();
/** Four hex characters that tell the authors of one thread apart. */
const CommunityAuthorTagSchema = z.string().regex(/^[0-9A-F]{4}$/).nullable();

const TEXT_RULE = { message: "a removed or deleted item has no text, and any other item has it" };
/** Erased items keep only their shell; `text` is the field that every other item must have. */
const textMatchesState = (
  item: { state: string; author_name: string | null; author_tag: string | null },
  text: string | null,
  ...optional: (string | null)[]
) =>
  item.state === "removed" || item.state === "deleted"
    ? [text, item.author_name, item.author_tag, ...optional].every((value) => value === null)
    : text !== null;

export const CommunityPlaceCardSchema = z.object({
  id: z.uuidv4(),
  district_id: z.string().regex(ADM2),
  name_en: z.string().min(1).nullable(),
  name_bn: z.string().min(1).nullable(),
  category: z.enum(FOOD_CATEGORIES),
  thumbnail_url: z.url().nullable(),
  rating: ReviewAverageSchema,
  coordinates: LngLatSchema,
  attribution_text: z.string().min(1),
}).refine(hasAName, NAME_RULE);

export const CommunityPostSchema = z.object({
  id: z.uuidv4(),
  district_id: z.string().regex(ADM2),
  type: z.enum(COMMUNITY_POST_TYPES),
  state: z.enum(COMMUNITY_ITEM_STATES),
  title: z.string().min(COMMUNITY_TITLE_MIN).max(COMMUNITY_TITLE_MAX).nullable(),
  body: z.string().min(1).max(COMMUNITY_POST_BODY_MAX).nullable(),
  author_name: CommunityNameSchema,
  author_tag: CommunityAuthorTagSchema,
  place: CommunityPlaceCardSchema.nullable(),
  is_resolved: z.boolean(),
  vote_count: CommunityCountSchema,
  reply_count: CommunityCountSchema,
  has_voted: z.boolean(),
  is_mine: z.boolean(),
  editable_until: CommunityTimeSchema.nullable(),
  edited_at: CommunityTimeSchema.nullable(),
  created_at: CommunityTimeSchema,
  last_activity_at: CommunityTimeSchema,
  expires_at: CommunityTimeSchema.nullable(),
}).refine((post) => textMatchesState(post, post.title, post.body), TEXT_RULE);

export const CommunityReplySchema = z.object({
  id: z.uuidv4(),
  post_id: z.uuidv4(),
  state: z.enum(COMMUNITY_ITEM_STATES).exclude(["deleted"]),
  body: z.string().min(1).max(COMMUNITY_REPLY_BODY_MAX).nullable(),
  author_name: CommunityNameSchema,
  author_tag: CommunityAuthorTagSchema,
  is_op: z.boolean(),
  place: CommunityPlaceCardSchema.nullable(),
  vote_count: CommunityCountSchema,
  has_voted: z.boolean(),
  is_mine: z.boolean(),
  editable_until: CommunityTimeSchema.nullable(),
  edited_at: CommunityTimeSchema.nullable(),
  created_at: CommunityTimeSchema,
  expires_at: CommunityTimeSchema.nullable(),
}).refine((reply) => textMatchesState(reply, reply.body), TEXT_RULE);

export const CommunityPostsResponseSchema = z.object({
  mode: z.enum(COMMUNITY_MODES),
  district_post_count: CommunityCountSchema,
  items: z.array(CommunityPostSchema),
  next_cursor: z.string().min(1).nullable(),
});

export const CommunityRepliesResponseSchema = z.object({
  items: z.array(CommunityReplySchema),
  next_cursor: z.string().min(1).nullable(),
});

export const CommunityPostDetailSchema = z.object({
  mode: z.enum(COMMUNITY_MODES).exclude(["off"]),
  post: CommunityPostSchema,
  replies: CommunityRepliesResponseSchema,
});

/**
 * Text as a guest typed it, trimmed. `min` counts characters as the CHECKs of 0026 do: three emoji are three,
 * although their JavaScript length is six. `max` counts that length, like the response schemas, and so is never
 * looser than the CHECKs. PostgreSQL cannot store U+0000.
 */
const communityText = (min: number, max: number) =>
  z.string().trim().max(max)
    .refine((text) => [...text].length >= min, { message: `needs at least ${min} characters` })
    .refine((text) => !text.includes("\0"), { message: "must not contain U+0000" });

/** Blank means no name. */
const CommunityNameInputSchema = z.union([z.string().trim().length(0), communityText(COMMUNITY_NAME_MIN, COMMUNITY_NAME_MAX)]);

/** Body of POST /posts. Unknown keys are rejected. The API also checks that the district is a known one. */
export const CreateCommunityPostInputSchema = z.strictObject({
  client_id: z.uuid(),
  district_id: z.string().regex(ADM2),
  type: z.enum(COMMUNITY_POST_TYPES),
  title: communityText(COMMUNITY_TITLE_MIN, COMMUNITY_TITLE_MAX),
  body: communityText(0, COMMUNITY_POST_BODY_MAX).optional(),
  author_name: CommunityNameInputSchema.optional(),
  place_id: z.uuidv4().optional(),
  contact_ack: z.boolean().optional(),
});

/** Body of POST /posts/:id/replies. Unknown keys are rejected. */
export const CreateCommunityReplyInputSchema = z.strictObject({
  client_id: z.uuid(),
  body: communityText(1, COMMUNITY_REPLY_BODY_MAX),
  author_name: CommunityNameInputSchema.optional(),
  place_id: z.uuidv4().optional(),
  contact_ack: z.boolean().optional(),
});

const hasAnEdit = (input: object) => Object.keys(input).some((key) => key !== "contact_ack");
const EDIT_RULE = { message: "needs at least one key besides contact_ack" };

/** Body of PATCH /posts/:id. Unknown keys are rejected, type and district_id among them: they never change. */
export const UpdateCommunityPostInputSchema = z.strictObject({
  title: communityText(COMMUNITY_TITLE_MIN, COMMUNITY_TITLE_MAX).optional(),
  body: communityText(0, COMMUNITY_POST_BODY_MAX).nullable().optional(),
  author_name: CommunityNameInputSchema.nullable().optional(),
  place_id: z.uuidv4().nullable().optional(),
  is_resolved: z.boolean().optional(),
  contact_ack: z.boolean().optional(),
}).refine(hasAnEdit, EDIT_RULE);

/** Body of PATCH /replies/:id. Unknown keys are rejected. */
export const UpdateCommunityReplyInputSchema = z.strictObject({
  body: communityText(1, COMMUNITY_REPLY_BODY_MAX).optional(),
  author_name: CommunityNameInputSchema.nullable().optional(),
  place_id: z.uuidv4().nullable().optional(),
  contact_ack: z.boolean().optional(),
}).refine(hasAnEdit, EDIT_RULE);

/** Body of POST …/report. Unknown keys are rejected. */
export const ReportCommunityItemInputSchema = z.strictObject({ reason: z.enum(COMMUNITY_REPORT_REASONS) });

export const CommunityPostResponseSchema = z.object({ post: CommunityPostSchema });
export const CommunityReplyResponseSchema = z.object({ reply: CommunityReplySchema });
export const CommunityVoteResponseSchema = z.object({ vote_count: CommunityCountSchema, has_voted: z.boolean() });

export const CommunityApiErrorResponseSchema = z.object({
  error: z.object({
    code: z.enum([...FOOD_ERROR_CODES, ...COMMUNITY_ERROR_CODES]),
    message: z.string().min(1),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
