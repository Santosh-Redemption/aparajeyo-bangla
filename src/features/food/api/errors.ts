import type { FOOD_ERROR_CODES } from "../contract/enums";
import type { CommunityErrorCode, DishPriceErrorCode } from "../types";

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

// Contract v0.7 §2.7. Only the community routes send the first group; the second replaces messages above
// that speak of places or pins.
const COMMUNITY_MESSAGES: Readonly<Record<CommunityErrorCode, string>> & Partial<Record<FoodErrorCode, string>> = {
  INVALID_COMMUNITY_INPUT: "The request body is not JSON, has an unknown key, or has a value that is missing or out of range.",
  AUTHOR_TOKEN_REQUIRED: "X-Author-Token must be 16 to 128 characters of A-Z, a-z, 0-9, _ and -.",
  COMMUNITY_CONTENT_REJECTED: "The text was not accepted.",
  COMMUNITY_LINK_NOT_ALLOWED: "The text has a link that is not allowed there.",
  COMMUNITY_PHONE_NOT_ALLOWED: "The text has a phone number where none is allowed.",
  CONTACT_ACK_REQUIRED: "Text with a phone number or a link needs contact_ack: true.",
  COMMUNITY_PLACE_INVALID: "place_id must be a visible place in the post's district.",
  AUTHOR_BANNED: "You can't post here right now.",
  NOT_ITEM_AUTHOR: "Only its author can do this.",
  OWN_ITEM_NOT_ALLOWED: "You cannot upvote or report your own item.",
  COMMUNITY_ITEM_NOT_FOUND: "No such post or reply.",
  THREAD_CLOSED: "This thread takes no new replies.",
  EDIT_WINDOW_CLOSED: "The text can only be edited for 15 minutes.",
  COMMUNITY_UNAVAILABLE: "The community is not available right now.",

  INVALID_ID: "The ID must be a UUID.",
  INVALID_QUERY: "Invalid community query: a parameter is unknown or out of range.",
};

export const communityErrorBody = (code: CommunityErrorCode | "INVALID_ID" | "INVALID_QUERY") =>
  ({ error: { code, message: COMMUNITY_MESSAGES[code] } });

// Contract v0.9 §2.9. Only the dish price routes send the first group; the second replaces messages above that
// speak of other items.
const DISH_PRICE_MESSAGES = {
  INVALID_DISH_PRICE_INPUT: "The request body is not JSON, has an unknown key, or has a value that is missing or out of range.",
  DISH_TEXT_NOT_ALLOWED: "The dish name and the option cannot have a link or a phone number.",
  DISH_PRICE_REJECTED: "The text was not accepted.",
  OFFICIAL_MENU_PRESENT: "This place shows its own official menu, so it takes no community prices.",
  DISH_PRICE_NOT_FOUND: "No such dish price.",
  COMMUNITY_MENUS_UNAVAILABLE: "Community dish prices are not available right now.",

  AUTHOR_BANNED: COMMUNITY_MESSAGES.AUTHOR_BANNED,
  NOT_ITEM_AUTHOR: COMMUNITY_MESSAGES.NOT_ITEM_AUTHOR,
  AUTHOR_TOKEN_REQUIRED: COMMUNITY_MESSAGES.AUTHOR_TOKEN_REQUIRED,
  OWN_ITEM_NOT_ALLOWED: "You cannot confirm or report your own price.",
  INVALID_ID: "The ID must be a UUID.",
  INVALID_QUERY: "Invalid query: place_id must be a UUID, and no other parameter is known.",
} satisfies Record<DishPriceErrorCode, string> & Partial<Record<CommunityErrorCode | FoodErrorCode, string>>;

export const dishPriceErrorBody = (code: keyof typeof DISH_PRICE_MESSAGES) =>
  ({ error: { code, message: DISH_PRICE_MESSAGES[code] } });
