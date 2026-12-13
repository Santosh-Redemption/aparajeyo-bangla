import { z } from "zod";
import {
  FOOD_CATEGORIES, FOOD_CUISINES, FOOD_ERROR_CODES, FOOD_PHOTO_SOURCES, FOOD_REVIEW_RATINGS, FOOD_SEARCH_SORTS,
  PLACE_SOURCES, SEARCH_LIMIT_MAX, SEARCH_LIMIT_MIN, SEARCH_Q_MAX,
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
const REVIEWER_TOKEN = /^[A-Za-z0-9_-]{16,128}$/;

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

export const FoodSearchItemSchema = FoodPinPropertiesSchema.safeExtend({
  coordinates: LngLatSchema,
  cuisines: z.array(z.enum(FOOD_CUISINES)),
  score: z.number().gte(0).lte(1).nullable(),
});

export const FoodSearchEchoSchema = z.object({
  q: z.string().min(1).max(SEARCH_Q_MAX).nullable(),
  district_id: z.string().regex(ADM2).nullable(),
  upazila_id: z.string().regex(ADM3).nullable(),
  category: z.array(z.enum(FOOD_CATEGORIES)),
  cuisine: z.array(z.enum(FOOD_CUISINES)),
  sort: z.enum(FOOD_SEARCH_SORTS),
  limit: z.number().int().min(SEARCH_LIMIT_MIN).max(SEARCH_LIMIT_MAX),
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
