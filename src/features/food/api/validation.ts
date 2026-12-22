// Query and parameter validation (Guide Appendix B.3).
import { zValidator } from "@hono/zod-validator";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import {
  FOOD_CATEGORIES, FOOD_CUISINES, FOOD_PIN_SORTS, FOOD_SEARCH_SORTS, PINS_LIMIT_MAX, PINS_LIMIT_MIN,
  MENU_PRICE_MAX, MENU_PRICE_MIN, SEARCH_DISH_MAX, SEARCH_LIMIT_DEFAULT, SEARCH_LIMIT_MAX, SEARCH_LIMIT_MIN,
  SEARCH_Q_MAX,
} from "../contract/enums";
import { SubmitFoodReviewInputSchema } from "../contract/schemas";
import type { FoodSearchEcho } from "../types";
import { type communityErrorBody, type dishPriceErrorBody, errorBody, type FoodErrorCode } from "./errors";
import { normalizeQueryText } from "./search_text";

const lng = z.number().gte(87.5).lte(93.5);
const lat = z.number().gte(20.0).lte(27.0);
const MAX_SPAN_DEG = 2.0;

const parseBbox = (s: string): number[] => s.split(",").map((p) => (p.trim() === "" ? Number.NaN : Number(p)));

const splitCsv = (s: string): string[] => s.split(",").map((p) => p.trim()).filter((p) => p !== "");
const sortUnique = <T extends string>(xs: T[]): T[] => [...new Set(xs)].sort();

// Plain base-10 digits only: z.coerce.number() would accept 0x10, 1e2 and " 5".
export const plainLimit = (min: number, max: number) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(min).max(max));

const BboxSchema = z
  .tuple([lng, lat, lng, lat])
  .refine(([x0, y0, x1, y1]) => x0 < x1 && y0 < y1, "min must be < max")
  .refine(([x0, y0, x1, y1]) => x1 - x0 <= MAX_SPAN_DEG && y1 - y0 <= MAX_SPAN_DEG, "span too large");

export const makePinsQuerySchema = (districtIds: ReadonlySet<string>) =>
  z
    .object({
      overlay: z.literal("food"),
      district_id: z.string().refine((v) => districtIds.has(v), "unknown district").optional(),
      bbox: z.string().transform(parseBbox).pipe(BboxSchema).optional(),
      category: z
        .string()
        .transform(splitCsv)
        .pipe(z.array(z.enum(FOOD_CATEGORIES)).min(1))
        .transform(sortUnique)
        .optional(),
      has_video: z.stringbool().optional(),
      sort: z.enum(FOOD_PIN_SORTS).optional(),
      limit: plainLimit(PINS_LIMIT_MIN, PINS_LIMIT_MAX).optional(),
    })
    .refine((q) => !(q.district_id !== undefined && q.bbox !== undefined), {
      path: ["scope"],
      message: "district_id and bbox are mutually exclusive",
    });

/** GET /api/v1/food/search (contract v0.5): the normalized request, with its defaults, is the echo. */
export const makeSearchQuerySchema = (
  districtIds: ReadonlySet<string>,
  upazilaDistricts: ReadonlyMap<string, string>,
) =>
  z
    .object({
      // Blank after trimming is absent; the length limit applies to the normalized text.
      q: z
        .string()
        .transform(normalizeQueryText)
        .pipe(z.string().max(SEARCH_Q_MAX))
        .transform((v) => (v === "" ? undefined : v))
        .optional(),
      district_id: z.string().refine((v) => districtIds.has(v), "unknown district").optional(),
      upazila_id: z.string().refine((v) => upazilaDistricts.has(v), "unknown upazila").optional(),
      category: z
        .string()
        .transform(splitCsv)
        .pipe(z.array(z.enum(FOOD_CATEGORIES)).min(1))
        .transform(sortUnique)
        .optional(),
      cuisine: z
        .string()
        .transform(splitCsv)
        .pipe(z.array(z.enum(FOOD_CUISINES)).min(1))
        .transform(sortUnique)
        .optional(),
      sort: z.enum(FOOD_SEARCH_SORTS).optional(),
      limit: plainLimit(SEARCH_LIMIT_MIN, SEARCH_LIMIT_MAX).optional(),
      // v0.8 (spec §9.3): a dish on a served menu, normalized like q; and a price cap in whole taka.
      dish: z
        .string()
        .transform(normalizeQueryText)
        .pipe(z.string().max(SEARCH_DISH_MAX))
        .transform((v) => (v === "" ? undefined : v))
        .optional(),
      max_price_bdt: plainLimit(MENU_PRICE_MIN, MENU_PRICE_MAX).optional(),
      // v0.9 (spec §7.2): only "true". It is not a filter of its own.
      include_community: z.literal("true").optional(),
    })
    // Browsing the whole country is the job of GET /api/v1/pins.
    .refine((q) => [q.q, q.district_id, q.upazila_id, q.category, q.cuisine, q.dish, q.max_price_bdt]
      .some((v) => v !== undefined), {
      path: ["filter"],
      message: "at least one filter is required",
    })
    .refine((q) => q.upazila_id === undefined || q.district_id === undefined
      || upazilaDistricts.get(q.upazila_id) === q.district_id, {
      path: ["scope"],
      message: "upazila_id must lie in district_id",
    })
    .refine((q) => !(q.sort === "relevance" && q.q === undefined && q.dish === undefined), {
      path: ["sort"],
      message: "relevance needs q or dish",
    })
    .transform((q): FoodSearchEcho => ({
      q: q.q ?? null,
      district_id: q.district_id ?? null,
      upazila_id: q.upazila_id ?? null,
      category: q.category ?? [],
      cuisine: q.cuisine ?? [],
      sort: q.sort ?? (q.q === undefined ? "default" : "relevance"),
      limit: q.limit ?? SEARCH_LIMIT_DEFAULT,
      // Only when sent: a request without them is a v0.5 request, echo and cache key included.
      ...(q.dish === undefined ? {} : { dish: q.dish }),
      ...(q.max_price_bdt === undefined ? {} : { max_price_bdt: q.max_price_bdt }),
      ...(q.include_community === undefined ? {} : { include_community: true }),
    }));

export const searchQueryValidator = (schema: ReturnType<typeof makeSearchQuerySchema>) =>
  zValidator("query", schema, (result, c) => {
    if (!result.success) {
      const field = String(result.error.issues[0]?.path[0] ?? "");
      return c.json(errorBody(CODE_BY_FIELD[field] ?? "INVALID_QUERY"), 400);
    }
  });

const CODE_BY_FIELD: Readonly<Record<string, FoodErrorCode>> = {
  district_id: "INVALID_DISTRICT",
  bbox: "INVALID_BBOX",
  category: "INVALID_CATEGORY",
  upazila_id: "INVALID_UPAZILA",
  cuisine: "INVALID_CUISINE",
};

/**
 * GET /api/v1/pins/food/:id/menu (contract v0.9). Lenient, as v0.8 was: only `include` is read, and every
 * other key is still ignored. The query is optional as a whole, so that a typed client may leave it out.
 */
const menuQuery = z.object({ include: z.literal("community").optional() }).optional();
export const menuQueryValidator = zValidator("query", menuQuery, (result, c) => {
  if (!result.success) return c.json(errorBody("INVALID_QUERY"), 400);
});

// One spelling per place: Postgres reads any letter case as the same uuid, so cache and dedupe keys must too.
const placeId = z.uuidv4().transform((id) => id.toLowerCase());

export const detailParamValidator = zValidator("param", z.object({ id: placeId }), (result, c) => {
  if (!result.success) return c.json(errorBody("INVALID_ID"), 400);
});

export const REVIEWS_PAGE_MAX = 50;
const REVIEWS_OFFSET_MAX = 10_000;

export const reviewsQueryValidator = zValidator(
  "query",
  z.object({
    limit: z.coerce.number().int().min(1).max(REVIEWS_PAGE_MAX).default(20),
    offset: z.coerce.number().int().min(0).max(REVIEWS_OFFSET_MAX).default(0),
  }),
  (result, c) => {
    if (!result.success) return c.json(errorBody("INVALID_QUERY"), 400);
  },
);

/**
 * Answers a body that is not JSON with `problem`. Hono's json validator would throw a 400 HTTPException
 * that onError turns into a 500. Hono caches the parsed body, so the validator does not read it again.
 */
export const jsonGuard = (problem: ReturnType<typeof communityErrorBody | typeof dishPriceErrorBody | typeof errorBody>) =>
  createMiddleware(async (c, next) => {
    try {
      await c.req.json();
    } catch {
      return c.json(problem, 400);
    }
    await next();
  });

export const reviewJsonGuard = jsonGuard(errorBody("INVALID_REVIEW"));

/** The review body (contract v0.3). Text arrives trimmed; moderation runs in the handler. */
export const reviewBodyValidator = zValidator("json", SubmitFoodReviewInputSchema, (result, c) => {
  if (!result.success) return c.json(errorBody("INVALID_REVIEW"), 400);
});

export const pinsQueryValidator =(schema: ReturnType<typeof makePinsQuerySchema>) =>
  zValidator("query", schema, (result, c) => {
    if (!result.success) {
      const field = String(result.error.issues[0]?.path[0] ?? "");
      return c.json(errorBody(CODE_BY_FIELD[field] ?? "INVALID_QUERY"), 400);
    }
  });
