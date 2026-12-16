// The contract parity matrix (Guide §7.3 Slice 1.7): every route x status x code the Food API serves.
// api/tests/contract/parity_matrix.test.ts turns each row into one test case.
import {
  CommunityPostDetailSchema, CommunityPostsResponseSchema, CommunityRepliesResponseSchema, FoodPinDetailSchema, FoodPinsFeatureCollectionSchema, FoodReviewsResponseSchema, FoodSearchResponseSchema, SubmitFoodReviewResponseSchema,
} from "../contract/schemas";
import type { FoodErrorCode } from "../types";

/** The place the matrix expects to be seeded: in BD3026, a tea stall with a video, inside BBOX. */
export const PLACE_ID = "f00d7000-0000-4000-8000-000000000001";
/** The community post the matrix expects to be seeded: published in BD3026, with one published reply. */
export const POST_ID = "c0de7000-0000-4000-8000-000000000001";

const PINS = "/api/v1/pins?overlay=food";

interface Request {
  route: "pins" | "detail" | "reviews" | "view" | "search" | "community" | "any";
  path: string;
  /** A JSON body to POST instead of a GET. */
  post?: unknown;
  /** Send the request this many times first, from a client IP of its own (rate limits). */
  repeatFirst?: number;
  /** Repeat the request with the first response's ETag in If-None-Match. */
  revalidate?: true;
  /** Serve the request from an app whose database cannot be reached. */
  databaseDown?: true;
}

export type MatrixRow = Request &
  (
    | {
        status: 200 | 201;
        body:
          | typeof FoodPinsFeatureCollectionSchema
          | typeof FoodPinDetailSchema
          | typeof FoodReviewsResponseSchema
          | typeof SubmitFoodReviewResponseSchema
          | typeof FoodSearchResponseSchema
          | typeof CommunityPostsResponseSchema
          | typeof CommunityPostDetailSchema
          | typeof CommunityRepliesResponseSchema;
      }
    | { status: 204 }
    | { status: 304 }
    | { status: 400 | 404 | 429 | 500; code: FoodErrorCode }
  );

const DISTRICT = `${PINS}&district_id=BD3026`;
const DETAIL = `/api/v1/pins/food/${PLACE_ID}`;
const UNKNOWN_ID = "f00d7000-0000-4000-8000-00000000ffff";
const REVIEWS = `${DETAIL}/reviews`;
const SEARCH = "/api/v1/food/search";
const COMMUNITY = "/api/v1/food/community";

const collection = { route: "pins", status: 200, body: FoodPinsFeatureCollectionSchema } as const;

export const CONTRACT_MATRIX: readonly MatrixRow[] = [
  { ...collection, path: PINS }, // the featured set
  { ...collection, path: DISTRICT },
  { ...collection, path: `${PINS}&bbox=90.38,23.70,90.42,23.73` },
  { ...collection, path: `${DISTRICT}&category=tea_stall` },
  { ...collection, path: `${PINS}&has_video=true` },
  { ...collection, path: `${DISTRICT}&sort=most_popular&limit=10` }, // v0.4
  { ...collection, path: `${DISTRICT}&sort=top_rated` },
  { ...collection, path: `${PINS}&sort=most_viewed` },
  { route: "pins", path: DISTRICT, revalidate: true, status: 304 },
  { route: "pins", path: `${PINS}&district_id=BD9999`, status: 400, code: "INVALID_DISTRICT" },
  { route: "pins", path: `${PINS}&bbox=1,2,3`, status: 400, code: "INVALID_BBOX" },
  { route: "pins", path: `${PINS}&category=pizza`, status: 400, code: "INVALID_CATEGORY" },
  { route: "pins", path: "/api/v1/pins?overlay=news", status: 400, code: "INVALID_QUERY" },
  { route: "pins", path: `${PINS}&sort=hot`, status: 400, code: "INVALID_QUERY" }, // v0.4
  { route: "pins", path: `${PINS}&limit=5001`, status: 400, code: "INVALID_QUERY" },
  { route: "pins", path: `${PINS}&limit=0x10`, status: 400, code: "INVALID_QUERY" },

  { route: "detail", path: DETAIL, status: 200, body: FoodPinDetailSchema },
  { route: "detail", path: DETAIL, revalidate: true, status: 304 },
  { route: "detail", path: "/api/v1/pins/food/not-a-uuid", status: 400, code: "INVALID_ID" },
  { route: "detail", path: `/api/v1/pins/food/${UNKNOWN_ID}`, status: 404, code: "FOOD_PLACE_NOT_FOUND" },

  { route: "reviews", path: `${REVIEWS}?limit=5`, status: 200, body: FoodReviewsResponseSchema },
  { route: "reviews", path: REVIEWS, revalidate: true, status: 304 },
  { route: "reviews", path: `${REVIEWS}?limit=0`, status: 400, code: "INVALID_QUERY" },
  { route: "reviews", path: REVIEWS, post: { rating: 4 }, status: 201, body: SubmitFoodReviewResponseSchema },
  { route: "reviews", path: REVIEWS, post: { rating: 9 }, status: 400, code: "INVALID_REVIEW" },
  { route: "reviews", path: REVIEWS, post: { rating: 1, comment: "f.u.c.k" }, status: 400, code: "REVIEW_INAPPROPRIATE_CONTENT" },
  { route: "reviews", path: "/api/v1/pins/food/not-a-uuid/reviews", post: { rating: 4 }, status: 400, code: "INVALID_ID" },
  { route: "reviews", path: `/api/v1/pins/food/${UNKNOWN_ID}/reviews`, post: { rating: 4 }, status: 404, code: "FOOD_PLACE_NOT_FOUND" },
  { route: "reviews", path: REVIEWS, post: { rating: 4 }, repeatFirst: 10, status: 429, code: "RATE_LIMITED" },

  // v0.4: the view beacon. A place that is not there is answered like one that is.
  { route: "view", path: `${DETAIL}/view`, post: {}, status: 204 },
  { route: "view", path: `/api/v1/pins/food/${UNKNOWN_ID}/view`, post: {}, status: 204 },
  { route: "view", path: "/api/v1/pins/food/not-a-uuid/view", post: {}, status: 400, code: "INVALID_ID" },
  { route: "view", path: `${DETAIL}/view`, post: {}, repeatFirst: 120, status: 429, code: "RATE_LIMITED" },

  // v0.5: place search. The seeded place is named "Test Kitchen" and serves bangladeshi food.
  { route: "search", path: `${SEARCH}?q=test%20kitchen&district_id=BD3026`, status: 200, body: FoodSearchResponseSchema },
  { route: "search", path: `${SEARCH}?q=deshi`, status: 200, body: FoodSearchResponseSchema }, // a cuisine synonym
  { route: "search", path: `${SEARCH}?cuisine=bangladeshi&category=tea_stall&sort=most_viewed&limit=5`, status: 200, body: FoodSearchResponseSchema },
  { route: "search", path: `${SEARCH}?district_id=BD3026`, revalidate: true, status: 304 },
  { route: "search", path: SEARCH, status: 400, code: "INVALID_QUERY" }, // no filter
  { route: "search", path: `${SEARCH}?district_id=BD3026&sort=relevance`, status: 400, code: "INVALID_QUERY" },
  { route: "search", path: `${SEARCH}?q=tea&limit=21`, status: 400, code: "INVALID_QUERY" },
  { route: "search", path: `${SEARCH}?district_id=BD9999`, status: 400, code: "INVALID_DISTRICT" },
  { route: "search", path: `${SEARCH}?upazila_id=BD99999999`, status: 400, code: "INVALID_UPAZILA" },
  { route: "search", path: `${SEARCH}?category=pizza`, status: 400, code: "INVALID_CATEGORY" },
  { route: "search", path: `${SEARCH}?cuisine=sushi`, status: 400, code: "INVALID_CUISINE" },
  { route: "search", path: `${SEARCH}?q=tea`, databaseDown: true, status: 500, code: "INTERNAL_ERROR" },

  // v0.7: the district community, switched on. The seeded district has one published post.
  { route: "community", path: `${COMMUNITY}/posts?district_id=BD3026`, status: 200, body: CommunityPostsResponseSchema },
  { route: "community", path: `${COMMUNITY}/posts?district_id=BD3026`, revalidate: true, status: 304 },
  { route: "community", path: `${COMMUNITY}/posts?district_id=BD9999`, status: 400, code: "INVALID_DISTRICT" },
  { route: "community", path: `${COMMUNITY}/posts?district_id=BD3026&page=2`, status: 400, code: "INVALID_QUERY" },
  { route: "community", path: `${COMMUNITY}/posts?district_id=BD3026`, databaseDown: true, status: 500, code: "INTERNAL_ERROR" },

  { route: "community", path: `${COMMUNITY}/posts/${POST_ID}`, status: 200, body: CommunityPostDetailSchema },
  { route: "community", path: `${COMMUNITY}/posts/${POST_ID}`, revalidate: true, status: 304 },
  { route: "community", path: `${COMMUNITY}/posts/not-a-uuid`, status: 400, code: "INVALID_ID" },
  { route: "community", path: `${COMMUNITY}/posts/${POST_ID}/replies`, status: 200, body: CommunityRepliesResponseSchema },
  { route: "community", path: `${COMMUNITY}/posts/${POST_ID}/replies?page=2`, status: 400, code: "INVALID_QUERY" },

  { route: "any", path: "/api/v1/unknown", status: 404, code: "NOT_FOUND" },
  { route: "any", path: DETAIL, databaseDown: true, status: 500, code: "INTERNAL_ERROR" },
];
