import type { FOOD_ERROR_CODES } from "../contract/enums";

export type FoodErrorCode = (typeof FOOD_ERROR_CODES)[number];

// Guide Appendix B.4.
const MESSAGES: Readonly<Record<FoodErrorCode, string>> = {
  INVALID_ID: "The place ID must be a UUID.",
  INVALID_DISTRICT: "district_id must be a known 6-character ADM2 P-code.",
  INVALID_BBOX: "bbox must be minLng,minLat,maxLng,maxLat inside Bangladesh with each span at most 2 degrees.",
  INVALID_CATEGORY: "category must be one or more comma-separated FoodCategory values.",
  INVALID_QUERY:
    'Invalid query: overlay must be "food", has_video must be a boolean, sort must be default, most_popular, most_viewed or top_rated, limit must be a whole number from 1 to 5000, and district_id and bbox cannot be combined.',
  FOOD_PLACE_NOT_FOUND: "No food place found for the given ID.",
  NOT_FOUND: "Route not found.",
  INTERNAL_ERROR: "Internal server error.",
  INVALID_REVIEW:
    "A review needs a JSON body with rating 1-5, and optionally author_name (max 50), comment (max 500) and reviewer_token.",
  REVIEW_INAPPROPRIATE_CONTENT:
    "The review was not accepted: its name or comment contains abusive language, a link or a phone number.",
  RATE_LIMITED: "Too many requests from this device or network. Try again after the number of seconds in Retry-After.",
  INVALID_UPAZILA: "upazila_id must be a known 10-character ADM3 P-code.",
  INVALID_CUISINE: "cuisine must be one or more comma-separated FoodCuisine values.",
};

/** `message` replaces the default where a route's own rules differ, such as another query. */
export const errorBody = (code: FoodErrorCode, message = MESSAGES[code]) => ({ error: { code, message } });
