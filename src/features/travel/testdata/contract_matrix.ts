import type { TravelErrorCode } from "../types";

export interface ImplementedMatrixCase {
  readonly name: string;
  readonly route: "pins" | "detail" | "view" | "search" | "health" | "any";
  readonly method: "GET" | "POST" | "DELETE";
  readonly path: string;
  readonly revalidate?: true;
  readonly repoDown?: true;
  readonly repeatFirst?: number;
  readonly status: 200 | 204 | 304 | 400 | 404 | 429 | 500;
  readonly code?: TravelErrorCode;
}

export interface PlannedErrorOwnership {
  readonly code: TravelErrorCode;
  readonly slice: string;
  readonly status: 400 | 404 | 429;
  readonly routes: readonly string[];
}

const PINS = "/api/v1/pins?overlay=travel";
export const MATRIX_SEEDED_PLACE_ID = "7a7e1001-0000-4000-8000-000000000001";
const UNKNOWN_PLACE_ID = "7a7e1001-0000-4000-8000-00000000ffff";
const DETAIL = `/api/v1/pins/travel/${MATRIX_SEEDED_PLACE_ID}`;

export const IMPLEMENTED_CONTRACT_MATRIX: readonly ImplementedMatrixCase[] = [
  // Success & conditional revalidation cases
  {
    name: "pins national featured view",
    route: "pins",
    method: "GET",
    path: PINS,
    status: 200,
  },
  {
    name: "pins scoped district view",
    route: "pins",
    method: "GET",
    path: `${PINS}&district_id=BD3026`,
    status: 200,
  },
  {
    name: "pins scoped bbox view",
    route: "pins",
    method: "GET",
    path: `${PINS}&bbox=90.35,23.68,90.45,23.78`,
    status: 200,
  },
  {
    name: "pins conditional 304 revalidation",
    route: "pins",
    method: "GET",
    path: `${PINS}&district_id=BD3026`,
    revalidate: true,
    status: 304,
  },
  {
    name: "health check ok",
    route: "health",
    method: "GET",
    path: "/api/v1/travel/health",
    status: 200,
  },

  // overlay validation -> 400 INVALID_QUERY
  {
    name: "missing overlay",
    route: "pins",
    method: "GET",
    path: "/api/v1/pins",
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "wrong overlay food",
    route: "pins",
    method: "GET",
    path: "/api/v1/pins?overlay=food",
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "wrong-case overlay TRAVEL",
    route: "pins",
    method: "GET",
    path: "/api/v1/pins?overlay=TRAVEL",
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "empty overlay",
    route: "pins",
    method: "GET",
    path: "/api/v1/pins?overlay=",
    status: 400,
    code: "INVALID_QUERY",
  },

  // district_id + bbox exclusivity -> 400 INVALID_QUERY
  {
    name: "district_id and bbox combined",
    route: "pins",
    method: "GET",
    path: `${PINS}&district_id=BD3026&bbox=90.35,23.68,90.45,23.78`,
    status: 400,
    code: "INVALID_QUERY",
  },

  // district_id validation -> 400 INVALID_DISTRICT
  {
    name: "empty district_id",
    route: "pins",
    method: "GET",
    path: `${PINS}&district_id=`,
    status: 400,
    code: "INVALID_DISTRICT",
  },
  {
    name: "wrong-format district_id",
    route: "pins",
    method: "GET",
    path: `${PINS}&district_id=dhaka`,
    status: 400,
    code: "INVALID_DISTRICT",
  },
  {
    name: "unknown valid-format district_id BD9999",
    route: "pins",
    method: "GET",
    path: `${PINS}&district_id=BD9999`,
    status: 400,
    code: "INVALID_DISTRICT",
  },
  {
    name: "lowercase district_id bd3026",
    route: "pins",
    method: "GET",
    path: `${PINS}&district_id=bd3026`,
    status: 400,
    code: "INVALID_DISTRICT",
  },
  {
    name: "upazila P-code passed as district_id",
    route: "pins",
    method: "GET",
    path: `${PINS}&district_id=BD30262000`,
    status: 400,
    code: "INVALID_DISTRICT",
  },

  // bbox validation -> 400 INVALID_BBOX
  {
    name: "empty bbox",
    route: "pins",
    method: "GET",
    path: `${PINS}&bbox=`,
    status: 400,
    code: "INVALID_BBOX",
  },
  {
    name: "three-number bbox",
    route: "pins",
    method: "GET",
    path: `${PINS}&bbox=90.3,23.7,90.4`,
    status: 400,
    code: "INVALID_BBOX",
  },
  {
    name: "five-number bbox",
    route: "pins",
    method: "GET",
    path: `${PINS}&bbox=90.3,23.7,90.4,23.8,1`,
    status: 400,
    code: "INVALID_BBOX",
  },
  {
    name: "non-numeric bbox",
    route: "pins",
    method: "GET",
    path: `${PINS}&bbox=a,b,c,d`,
    status: 400,
    code: "INVALID_BBOX",
  },
  {
    name: "NaN in bbox",
    route: "pins",
    method: "GET",
    path: `${PINS}&bbox=NaN,23.7,90.4,23.8`,
    status: 400,
    code: "INVALID_BBOX",
  },
  {
    name: "Infinity in bbox",
    route: "pins",
    method: "GET",
    path: `${PINS}&bbox=90.3,23.7,Infinity,23.8`,
    status: 400,
    code: "INVALID_BBOX",
  },
  {
    name: "scientific notation 1e2 in bbox",
    route: "pins",
    method: "GET",
    path: `${PINS}&bbox=1e2,23.7,90.4,23.8`,
    status: 400,
    code: "INVALID_BBOX",
  },
  {
    name: "bbox outside Bangladesh west bound",
    route: "pins",
    method: "GET",
    path: `${PINS}&bbox=87.4,23.7,88.4,24.0`,
    status: 400,
    code: "INVALID_BBOX",
  },
  {
    name: "bbox minLng >= maxLng",
    route: "pins",
    method: "GET",
    path: `${PINS}&bbox=90.5,23.7,90.5,23.8`,
    status: 400,
    code: "INVALID_BBOX",
  },
  {
    name: "bbox minLat >= maxLat",
    route: "pins",
    method: "GET",
    path: `${PINS}&bbox=90.3,23.9,90.4,23.8`,
    status: 400,
    code: "INVALID_BBOX",
  },
  {
    name: "bbox span 2.0001 exceeds 2.0 deg cap",
    route: "pins",
    method: "GET",
    path: `${PINS}&bbox=88.0,22.0,90.0001,23.0`,
    status: 400,
    code: "INVALID_BBOX",
  },

  // category validation -> 400 INVALID_CATEGORY
  {
    name: "empty category",
    route: "pins",
    method: "GET",
    path: `${PINS}&category=`,
    status: 400,
    code: "INVALID_CATEGORY",
  },
  {
    name: "trailing comma category",
    route: "pins",
    method: "GET",
    path: `${PINS}&category=beach_coast,`,
    status: 400,
    code: "INVALID_CATEGORY",
  },
  {
    name: "leading comma category",
    route: "pins",
    method: "GET",
    path: `${PINS}&category=,beach_coast`,
    status: 400,
    code: "INVALID_CATEGORY",
  },
  {
    name: "unknown category",
    route: "pins",
    method: "GET",
    path: `${PINS}&category=street_food`,
    status: 400,
    code: "INVALID_CATEGORY",
  },
  {
    name: "uppercase category BEACH_COAST",
    route: "pins",
    method: "GET",
    path: `${PINS}&category=BEACH_COAST`,
    status: 400,
    code: "INVALID_CATEGORY",
  },

  // season validation -> 400 INVALID_SEASON
  {
    name: "empty season",
    route: "pins",
    method: "GET",
    path: `${PINS}&season=`,
    status: 400,
    code: "INVALID_SEASON",
  },
  {
    name: "trailing comma season",
    route: "pins",
    method: "GET",
    path: `${PINS}&season=winter,`,
    status: 400,
    code: "INVALID_SEASON",
  },
  {
    name: "unknown season autumn",
    route: "pins",
    method: "GET",
    path: `${PINS}&season=autumn`,
    status: 400,
    code: "INVALID_SEASON",
  },
  {
    name: "uppercase season WINTER",
    route: "pins",
    method: "GET",
    path: `${PINS}&season=WINTER`,
    status: 400,
    code: "INVALID_SEASON",
  },

  // has_video validation -> 400 INVALID_QUERY
  {
    name: "has_video=1",
    route: "pins",
    method: "GET",
    path: `${PINS}&has_video=1`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "has_video=0",
    route: "pins",
    method: "GET",
    path: `${PINS}&has_video=0`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "has_video=yes",
    route: "pins",
    method: "GET",
    path: `${PINS}&has_video=yes`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "has_video=TRUE",
    route: "pins",
    method: "GET",
    path: `${PINS}&has_video=TRUE`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "has_video empty",
    route: "pins",
    method: "GET",
    path: `${PINS}&has_video=`,
    status: 400,
    code: "INVALID_QUERY",
  },

  // sort validation -> 400 INVALID_QUERY
  {
    name: "sort=relevance on pins route",
    route: "pins",
    method: "GET",
    path: `${PINS}&sort=relevance`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "sort=DEFAULT wrong case",
    route: "pins",
    method: "GET",
    path: `${PINS}&sort=DEFAULT`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "sort=popular unknown value",
    route: "pins",
    method: "GET",
    path: `${PINS}&sort=popular`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "sort empty",
    route: "pins",
    method: "GET",
    path: `${PINS}&sort=`,
    status: 400,
    code: "INVALID_QUERY",
  },

  // limit validation -> 400 INVALID_QUERY
  {
    name: "limit=0",
    route: "pins",
    method: "GET",
    path: `${PINS}&limit=0`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "limit=-1",
    route: "pins",
    method: "GET",
    path: `${PINS}&limit=-1`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "limit=01 leading zero",
    route: "pins",
    method: "GET",
    path: `${PINS}&limit=01`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "limit=0x10 hex",
    route: "pins",
    method: "GET",
    path: `${PINS}&limit=0x10`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "limit=1e2 scientific notation",
    route: "pins",
    method: "GET",
    path: `${PINS}&limit=1e2`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "limit=1.5 decimal",
    route: "pins",
    method: "GET",
    path: `${PINS}&limit=1.5`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "limit=5001 above max",
    route: "pins",
    method: "GET",
    path: `${PINS}&limit=5001`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "limit=99999999999999999999 unsafe integer",
    route: "pins",
    method: "GET",
    path: `${PINS}&limit=99999999999999999999`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "limit empty",
    route: "pins",
    method: "GET",
    path: `${PINS}&limit=`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "limit=abc non-numeric",
    route: "pins",
    method: "GET",
    path: `${PINS}&limit=abc`,
    status: 400,
    code: "INVALID_QUERY",
  },

  // 404 NOT_FOUND on unknown routes
  {
    name: "unknown api v1 route",
    route: "any",
    method: "GET",
    path: "/api/v1/unknown",
    status: 404,
    code: "NOT_FOUND",
  },
  {
    name: "unknown api v2 pins route",
    route: "any",
    method: "GET",
    path: "/api/v2/pins?overlay=travel",
    status: 404,
    code: "NOT_FOUND",
  },
  {
    name: "unknown root path",
    route: "any",
    method: "GET",
    path: "/random",
    status: 404,
    code: "NOT_FOUND",
  },

  // detail hydration & view beacon (Slice 1.6)
  {
    name: "detail hydrated 200",
    route: "detail",
    method: "GET",
    path: DETAIL,
    status: 200,
  },
  {
    name: "detail conditional 304 revalidation",
    route: "detail",
    method: "GET",
    path: DETAIL,
    revalidate: true,
    status: 304,
  },
  {
    name: "detail invalid id",
    route: "detail",
    method: "GET",
    path: "/api/v1/pins/travel/not-a-uuid",
    status: 400,
    code: "INVALID_ID",
  },
  {
    name: "detail unknown id 404",
    route: "detail",
    method: "GET",
    path: `/api/v1/pins/travel/${UNKNOWN_PLACE_ID}`,
    status: 404,
    code: "TRAVEL_PLACE_NOT_FOUND",
  },
  {
    name: "view beacon seeded place",
    route: "view",
    method: "POST",
    path: `${DETAIL}/view`,
    status: 204,
  },
  {
    name: "view beacon unknown id still 204",
    route: "view",
    method: "POST",
    path: `/api/v1/pins/travel/${UNKNOWN_PLACE_ID}/view`,
    status: 204,
  },
  {
    name: "view beacon invalid id 400",
    route: "view",
    method: "POST",
    path: "/api/v1/pins/travel/not-a-uuid/view",
    status: 400,
    code: "INVALID_ID",
  },
  {
    name: "view beacon rate limited 429",
    route: "view",
    method: "POST",
    path: `${DETAIL}/view`,
    repeatFirst: 120,
    status: 429,
    code: "RATE_LIMITED",
  },

  // search (Slice 1.7)
  {
    name: "search q=Lalbagh 200",
    route: "search",
    method: "GET",
    path: "/api/v1/travel/search?q=Lalbagh",
    status: 200,
  },
  {
    name: "search conditional 304 revalidation",
    route: "search",
    method: "GET",
    path: "/api/v1/travel/search?q=Lalbagh",
    revalidate: true,
    status: 304,
  },
  {
    name: "search no filters 400 INVALID_QUERY",
    route: "search",
    method: "GET",
    path: "/api/v1/travel/search",
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "search unknown district_id 400 INVALID_DISTRICT",
    route: "search",
    method: "GET",
    path: "/api/v1/travel/search?district_id=BD9999",
    status: 400,
    code: "INVALID_DISTRICT",
  },
  {
    name: "search unknown upazila_id 400 INVALID_UPAZILA",
    route: "search",
    method: "GET",
    path: "/api/v1/travel/search?upazila_id=BD99999999",
    status: 400,
    code: "INVALID_UPAZILA",
  },
  {
    name: "search invalid-format upazila_id 400 INVALID_UPAZILA",
    route: "search",
    method: "GET",
    path: "/api/v1/travel/search?upazila_id=dhaka",
    status: 400,
    code: "INVALID_UPAZILA",
  },
  {
    name: "search upazila outside district 400 INVALID_QUERY",
    route: "search",
    method: "GET",
    path: "/api/v1/travel/search?district_id=BD6091&upazila_id=BD30262000",
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "search sort=relevance without q 400 INVALID_QUERY",
    route: "search",
    method: "GET",
    path: "/api/v1/travel/search?district_id=BD3026&sort=relevance",
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "search limit=21 exceeds max 20",
    route: "search",
    method: "GET",
    path: "/api/v1/travel/search?q=Lalbagh&limit=21",
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "search q exceeding 100 chars",
    route: "search",
    method: "GET",
    path: `/api/v1/travel/search?q=${"a".repeat(101)}`,
    status: 400,
    code: "INVALID_QUERY",
  },
  {
    name: "search invalid category 400 INVALID_CATEGORY",
    route: "search",
    method: "GET",
    path: "/api/v1/travel/search?category=restaurant",
    status: 400,
    code: "INVALID_CATEGORY",
  },
  {
    name: "search invalid season 400 INVALID_SEASON",
    route: "search",
    method: "GET",
    path: "/api/v1/travel/search?season=autumn",
    status: 400,
    code: "INVALID_SEASON",
  },

  // 500 INTERNAL_ERROR on backing failure
  {
    name: "repository error becomes 500 INTERNAL_ERROR",
    route: "pins",
    method: "GET",
    path: PINS,
    repoDown: true,
    status: 500,
    code: "INTERNAL_ERROR",
  },
  {
    name: "search repository error becomes 500 INTERNAL_ERROR",
    route: "search",
    method: "GET",
    path: "/api/v1/travel/search?q=Lalbagh",
    repoDown: true,
    status: 500,
    code: "INTERNAL_ERROR",
  },
];

/**
 * Planned route error-code ownership (all 11/11 TravelErrorCodes are now implemented in Phase 1).
 */
export const PLANNED_ERROR_CODE_OWNERSHIP: readonly PlannedErrorOwnership[] = [];
