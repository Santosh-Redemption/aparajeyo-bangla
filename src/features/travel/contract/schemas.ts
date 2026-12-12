import { z } from "zod";
import {
  BD_LAT_MAX,
  BD_LAT_MIN,
  BD_LNG_MAX,
  BD_LNG_MIN,
  PLACE_SOURCES,
  SEARCH_LIMIT_MAX,
  SEARCH_LIMIT_MIN,
  SEARCH_Q_MAX,
  TRAVEL_CATEGORIES,
  TRAVEL_ERROR_CODES,
  TRAVEL_PHOTO_SOURCES,
  TRAVEL_PIN_SORTS,
  TRAVEL_SEARCH_SORTS,
  TRAVEL_SEASONS,
} from "./enums";

const ADM2_REGEX = /^BD[0-9]{4}$/;
const ADM3_REGEX = /^BD[0-9]{8}$/;
const DHAKA_ISO_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?\+06:00$/;
const DATE_YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const YT_VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const YT_CHANNEL_ID_REGEX = /^UC[A-Za-z0-9_-]{22}$/;

const FORBIDDEN_MEDIA_HOSTS = new Set<string>([
  ["upload", "wikimedia", "org"].join("."),
  ["maps", "googleapis", "com"].join("."),
  ["places", "googleapis", "com"].join("."),
]);
const FORBIDDEN_GOOGLE_MAPS_PREFIX = ["maps", "google", ""].join(".");

function isAllowedMediaUrl(rawUrl: string): boolean {
  const parsed = URL.parse(rawUrl);
  if (parsed === null) return false;
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  const host = parsed.hostname.toLowerCase();
  if (FORBIDDEN_MEDIA_HOSTS.has(host)) return false;
  if (host.startsWith(FORBIDDEN_GOOGLE_MAPS_PREFIX)) return false;
  return true;
}

const hasBilingualName = (v: { name_en: string | null; name_bn: string | null }): boolean =>
  v.name_en !== null || v.name_bn !== null;

const BILINGUAL_NAME_ERROR = {
  message: "at least one of name_en / name_bn must be non-null",
};

/* -------------------------------------------------------------------------- */
/* Primitives & Closed Enum Schemas                                           */
/* -------------------------------------------------------------------------- */

export const TravelCategorySchema = z.enum(TRAVEL_CATEGORIES);
export const TravelSeasonSchema = z.enum(TRAVEL_SEASONS);
export const PlaceSourceSchema = z.enum(PLACE_SOURCES);
export const TravelPhotoSourceSchema = z.enum(TRAVEL_PHOTO_SOURCES);
export const TravelPinSortSchema = z.enum(TRAVEL_PIN_SORTS);
export const TravelSearchSortSchema = z.enum(TRAVEL_SEARCH_SORTS);
export const TravelErrorCodeSchema = z.enum(TRAVEL_ERROR_CODES);

export const LngLatSchema = z.tuple([
  z.number().gte(BD_LNG_MIN).lte(BD_LNG_MAX),
  z.number().gte(BD_LAT_MIN).lte(BD_LAT_MAX),
]);

export const UuidV4Schema = z.uuidv4();
export const DistrictIdSchema = z.string().regex(ADM2_REGEX);
export const UpazilaIdSchema = z.string().regex(ADM3_REGEX);
export const DhakaTimestampSchema = z
  .string()
  .regex(DHAKA_ISO_REGEX)
  .refine((v) => !Number.isNaN(Date.parse(v)), {
    message: "must be a valid ISO 8601 timestamp in Asia/Dhaka (+06:00)",
  });
export const DateYmdSchema = z.string().regex(DATE_YMD_REGEX);

export const SignedImgproxyUrlSchema = z.url().refine(isAllowedMediaUrl, {
  message: "must be an http(s) URL and must not use forbidden media or map hosts",
});

const ReviewAverageSchema = z.number().gte(1).lte(5).nullable();
const ReviewCountSchema = z.number().int().positive().nullable();
const ViewCountSchema = z.number().int().nonnegative();

/* -------------------------------------------------------------------------- */
/* 1. GET /api/v1/pins?overlay=travel                                         */
/* -------------------------------------------------------------------------- */

const TravelPinPropertiesBaseSchema = z.object({
  id: UuidV4Schema,
  pin_type: z.literal("travel_poi"),
  district_id: DistrictIdSchema,
  upazila_id: UpazilaIdSchema.nullable(),
  name_en: z.string().min(1).nullable(),
  name_bn: z.string().min(1).nullable(),
  category: TravelCategorySchema,
  has_video: z.boolean(),
  thumbnail_url: SignedImgproxyUrlSchema.nullable(),
  source: PlaceSourceSchema,
  view_count: ViewCountSchema,
  rating: ReviewAverageSchema,
});

export const TravelPinPropertiesSchema = TravelPinPropertiesBaseSchema.refine(
  hasBilingualName,
  BILINGUAL_NAME_ERROR,
);

export const TravelPinFeatureSchema = z
  .object({
    type: z.literal("Feature"),
    id: UuidV4Schema,
    geometry: z.object({
      type: z.literal("Point"),
      coordinates: LngLatSchema,
    }),
    properties: TravelPinPropertiesSchema,
  })
  .refine((f) => f.id === f.properties.id, {
    message: "feature.id must equal properties.id",
  });

export const TravelPinsMetadataSchema = z.object({
  overlay: z.literal("travel"),
  district_id: DistrictIdSchema.nullable(),
  total_count: z.number().int().nonnegative(),
  truncated: z.boolean(),
  dataset_version: DateYmdSchema,
  attribution_text: z.string().min(1),
});

export const TravelPinsFeatureCollectionSchema = z
  .object({
    type: z.literal("FeatureCollection"),
    metadata: TravelPinsMetadataSchema,
    features: z.array(TravelPinFeatureSchema),
  })
  .refine((c) => c.metadata.total_count === c.features.length, {
    message: "metadata.total_count must equal features.length",
  });

/* -------------------------------------------------------------------------- */
/* 2. GET /api/v1/pins/travel/:id                                             */
/* -------------------------------------------------------------------------- */

export const TravelPhotoCreditSchema = z.object({
  author: z.string().min(1),
  license: z.string().min(1),
  license_url: z.url(),
  source_page_url: SignedImgproxyUrlSchema,
});

export const TravelPhotoSchema = z.object({
  thumb_url: SignedImgproxyUrlSchema,
  url: SignedImgproxyUrlSchema,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  source: TravelPhotoSourceSchema,
  credit: TravelPhotoCreditSchema,
});

export const TravelVideoSchema = z.object({
  video_id: z.string().regex(YT_VIDEO_ID_REGEX),
  title: z.string().min(1),
  channel_id: z.string().regex(YT_CHANNEL_ID_REGEX),
  channel_title: z.string().min(1),
  published_at: DhakaTimestampSchema,
  duration_seconds: z.number().int().nonnegative(),
  start_seconds: z.number().int().nonnegative().nullable(),
});

export const OsmAttributionSchema = z.object({
  text: z.string().min(1),
  url: z.url(),
  license: z.string().min(1),
});

export const TravelPinDetailSchema = z
  .object({
    id: UuidV4Schema,
    pin_type: z.literal("travel_poi"),
    district_id: DistrictIdSchema,
    district_name_en: z.string().min(1),
    district_name_bn: z.string().min(1),
    upazila_id: UpazilaIdSchema.nullable(),
    upazila_name_en: z.string().min(1).nullable(),
    upazila_name_bn: z.string().min(1).nullable(),
    coordinates: LngLatSchema,
    name_en: z.string().min(1).nullable(),
    name_bn: z.string().min(1).nullable(),
    category: TravelCategorySchema,
    best_seasons: z.array(TravelSeasonSchema),
    description_en: z.string().nullable(),
    description_bn: z.string().nullable(),
    address_en: z.string().nullable(),
    address_bn: z.string().nullable(),
    opening_hours: z.string().nullable(),
    entry_fee_note: z.string().nullable(),
    phone: z.string().nullable(),
    website: z.string().nullable(),
    photos: z.array(TravelPhotoSchema),
    youtube_video_ids: z.array(z.string().regex(YT_VIDEO_ID_REGEX)),
    videos: z.array(TravelVideoSchema),
    source: PlaceSourceSchema,
    source_id: z.string().min(1),
    osm_attribution: OsmAttributionSchema,
    rating: ReviewAverageSchema,
    review_count: ReviewCountSchema,
    view_count: ViewCountSchema,
    updated_at: DhakaTimestampSchema,
  })
  .superRefine((d, ctx) => {
    if (!hasBilingualName(d)) {
      ctx.addIssue({
        code: "custom",
        path: ["name_en"],
        message: BILINGUAL_NAME_ERROR.message,
      });
    }

    if (
      d.youtube_video_ids.length !== d.videos.length ||
      d.youtube_video_ids.some((id, i) => d.videos[i]?.video_id !== id)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["youtube_video_ids"],
        message: "youtube_video_ids must match videos[].video_id in length and order",
      });
    }

    const bothNull = d.rating === null && d.review_count === null;
    const bothPresent = d.rating !== null && d.review_count !== null && d.review_count >= 1;
    if (!bothNull && !bothPresent) {
      ctx.addIssue({
        code: "custom",
        path: ["review_count"],
        message: "rating and review_count must both be null or both present with review_count >= 1",
      });
    }
  });

/* -------------------------------------------------------------------------- */
/* 3. GET /api/v1/travel/search                                               */
/* -------------------------------------------------------------------------- */

export const TravelSearchEchoSchema = z
  .object({
    q: z.string().min(1).max(SEARCH_Q_MAX).nullable(),
    district_id: DistrictIdSchema.nullable(),
    upazila_id: UpazilaIdSchema.nullable(),
    category: z.array(TravelCategorySchema),
    season: z.array(TravelSeasonSchema),
    sort: TravelSearchSortSchema,
    limit: z.number().int().min(SEARCH_LIMIT_MIN).max(SEARCH_LIMIT_MAX),
  })
  .refine((e) => e.sort !== "relevance" || e.q !== null, {
    message: 'sort "relevance" requires non-null q',
  });

export const TravelSearchItemSchema = TravelPinPropertiesBaseSchema.extend({
  coordinates: LngLatSchema,
  best_seasons: z.array(TravelSeasonSchema),
  score: z.number().gte(0).lte(1).nullable(),
}).refine(hasBilingualName, BILINGUAL_NAME_ERROR);

export const TravelSearchResponseSchema = z
  .object({
    query: TravelSearchEchoSchema,
    total_count: z.number().int().nonnegative(),
    truncated: z.boolean(),
    dataset_version: DateYmdSchema,
    attribution_text: z.string().min(1),
    items: z.array(TravelSearchItemSchema),
  })
  .refine((r) => r.total_count === r.items.length, {
    message: "total_count must equal items.length",
  })
  .refine((r) => r.items.length <= r.query.limit, {
    message: "items.length must not exceed query.limit",
  });

/* -------------------------------------------------------------------------- */
/* 4. Standard Error Envelope                                                 */
/* -------------------------------------------------------------------------- */

export const ApiErrorResponseSchema = z.object({
  error: z.object({
    code: TravelErrorCodeSchema,
    message: z.string().min(1),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
