import type { ApiErrorResponse, TravelErrorCode } from "../types";

export type TravelHttpStatus = 400 | 404 | 429 | 500;

export const TRAVEL_ERROR_MESSAGES: Readonly<Record<TravelErrorCode, string>> = {
  INVALID_ID: "The destination ID must be a UUID v4.",
  INVALID_DISTRICT: "district_id must be a known 6-character ADM2 P-code.",
  INVALID_UPAZILA: "upazila_id must be a known 10-character ADM3 P-code.",
  INVALID_BBOX:
    "bbox must be minLng,minLat,maxLng,maxLat inside Bangladesh with each span at most 2 degrees.",
  INVALID_CATEGORY:
    "category must be one or more comma-separated TravelCategory values.",
  INVALID_SEASON:
    "season must be one or more comma-separated TravelSeason values.",
  INVALID_QUERY:
    'Invalid query: overlay must be "travel", has_video must be true or false, sort must be default, most_popular, most_viewed, or top_rated, limit must be an integer from 1 to 5000, and district_id and bbox cannot be combined.',
  TRAVEL_PLACE_NOT_FOUND: "No travel destination found for the given ID.",
  NOT_FOUND: "Route not found.",
  RATE_LIMITED:
    "Too many requests from this device or network. Try again after the number of seconds in Retry-After.",
  INTERNAL_ERROR: "Internal server error.",
};

/** Builds a contract-compliant API error payload. */
export function errorBody(
  code: TravelErrorCode,
  message: string = TRAVEL_ERROR_MESSAGES[code],
  details?: Record<string, unknown>,
): ApiErrorResponse {
  return {
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  };
}

/** Typed HTTP error raised by Travel API validation and domain layers. */
export class TravelApiError extends Error {
  readonly status: TravelHttpStatus;
  readonly code: TravelErrorCode;
  readonly details?: Record<string, unknown>;
  readonly retryAfterSeconds?: number;

  constructor(
    status: TravelHttpStatus,
    code: TravelErrorCode,
    message: string = TRAVEL_ERROR_MESSAGES[code],
    options?: {
      details?: Record<string, unknown>;
      retryAfterSeconds?: number;
      cause?: unknown;
    },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "TravelApiError";
    this.status = status;
    this.code = code;
    this.details = options?.details;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

export interface NormalizedErrorResponse {
  readonly status: TravelHttpStatus;
  readonly body: ApiErrorResponse;
  readonly retryAfterSeconds?: number;
}

/**
 * Normalizes any thrown value into a safe HTTP error response.
 * Unknown errors always become HTTP 500 INTERNAL_ERROR without leaking internal details.
 */
export function toErrorResponse(err: unknown): NormalizedErrorResponse {
  if (err instanceof TravelApiError) {
    return {
      status: err.status,
      body: errorBody(err.code, err.message, err.details),
      ...(err.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: err.retryAfterSeconds }
        : {}),
    };
  }
  return {
    status: 500,
    body: errorBody("INTERNAL_ERROR"),
  };
}
