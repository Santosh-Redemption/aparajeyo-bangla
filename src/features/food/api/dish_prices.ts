// Community dish prices (contract v0.9 §2.9, ADR-F16), mounted at /api/v1: guests report what a dish costs at a
// place without an official menu.
import { zValidator } from "@hono/zod-validator";
import { type Context, Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import { normalizeText } from "../contract/contact";
import {
  DISH_NAME_MAX, DISH_NAME_MIN, DISH_OPTION_MAX, DISH_PRICE_FRESH_DAYS, DISH_PRICE_OBSERVED_DAYS, MENU_SERVED_DAYS,
} from "../contract/enums";
import { hasContactDetails } from "../contract/dish_text";
import {
  ConfirmDishPriceResponseSchema, CreateDishPriceInputSchema, DishPriceResponseSchema, OwnDishPricesResponseSchema,
  ReportDishPriceInputSchema,
} from "../contract/schemas";
import type { OwnDishPricesResponse } from "../types";
import { type AttemptWindow, authorHashOf, ONE_DAY, privateRead, requireAuthor as requireAuthorWith, takeAttempt as takeAttemptOf, TEN_MINUTES } from "./author";
import type { Clock } from "./clock";
import type { CommunityRepository } from "./community_repository";
import type { Config } from "./config";
import type { DishPriceModerator } from "./dish_price_moderation";
import type { DishPriceRepository, OwnDishPriceRow, ServedSince } from "./dish_price_repository";
import { dishPriceErrorBody, errorBody } from "./errors";
import type { Logger } from "./logger";
import { toOwnDishPrice } from "./mappers";
import type { RateLimiter } from "./ratelimit";
import type { FoodRepository } from "./repository";
import { rateLimited, requestIp } from "./request";
import { reviewerHash } from "./reviewer";
import { normalizeQueryText } from "./search_text";
import { detailParamValidator, jsonGuard } from "./validation";
import type { ValkeyCache } from "./valkey";

interface DishPriceDeps {
  config: Pick<Config, "communityMenus" | "reviews">;
  repo: Pick<FoodRepository, "findSurvivor">;
  /** One ban covers everything a guest writes. */
  community: Pick<CommunityRepository, "isBanned">;
  dishPrices: DishPriceRepository;
  dishModerator: DishPriceModerator;
  rateLimiter: RateLimiter;
  cache: Pick<ValkeyCache, "bumpCommunityMenuEpoch">;
  clock: Clock;
  logger: Logger;
}

const INVALID_INPUT = dishPriceErrorBody("INVALID_DISH_PRICE_INPUT");
const DAY_MS = 86_400_000;
const DHAKA_OFFSET_MS = 6 * 3_600_000; // Bangladesh has no daylight saving time

/** The calendar day in Dhaka, `daysBefore` days before now. */
const dhakaDay = (clock: Clock, daysBefore = 0) =>
  new Date(clock.now() + DHAKA_OFFSET_MS - daysBefore * DAY_MS).toISOString().slice(0, 10);

const DISH_KEY_MAX = 100; // community_dish_prices_dish_key_chk
const characters = (text: string) => [...text].length;
/** As the worker writes the names of official menus (model.py): NFC, with single spaces. */
const tidy = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim();
/** The first Bangla or Latin letter decides, as in the worker's _script_of. Bangla digits are not letters. */
function isBangla(text: string): boolean {
  const letter = /(?=\p{L})[\p{Script=Bengali}\p{Script=Latin}]/u.exec(text)?.[0];
  return letter !== undefined && /\p{Script=Bengali}/u.test(letter);
}

/**
 * The contract's input, and what it cannot say: the days, and the bounds of the text as it is stored. Beyond
 * these, a CHECK of 0028 would answer with a 500.
 */
const createInputSchema = (clock: Clock) =>
  CreateDishPriceInputSchema.transform((input, ctx) => {
    const name = tidy(input.dish_name);
    const option = input.option == null ? null : tidy(input.option);
    const observedOn = input.observed_on ?? dhakaDay(clock);
    const dishNameNorm = normalizeQueryText(name);
    const dishKey = `${dishNameNorm}|${normalizeQueryText(option ?? "")}`;
    // Invisible characters are kept, because Bangla needs its joiners, but they are not text on their own.
    const isText = (text: string, min: number, max: number) =>
      text.length <= max && !text.includes("\0") && characters(normalizeText(text).trim()) >= min;
    const isDay = z.iso.date().safeParse(observedOn).success
      && observedOn <= dhakaDay(clock) && observedOn >= dhakaDay(clock, DISH_PRICE_OBSERVED_DAYS);
    if (!isDay || !isText(name, DISH_NAME_MIN, DISH_NAME_MAX) || characters(dishKey) > DISH_KEY_MAX
      || (option !== null && !isText(option, 1, DISH_OPTION_MAX))) {
      ctx.addIssue("out of range");
      return z.NEVER;
    }
    return {
      clientId: input.client_id,
      category: input.category,
      name,
      nameEn: isBangla(name) ? null : name,
      nameBn: isBangla(name) ? name : null,
      dishKey,
      dishNameNorm,
      option,
      servings: input.servings ?? null,
      priceBdt: input.price_bdt,
      observedOn,
    };
  });

const createValidator = (clock: Clock) =>
  zValidator("json", createInputSchema(clock), (result, c) => {
    if (!result.success) return c.json(INVALID_INPUT, 400);
  });

/** Spec §6.2. The limits per IP are looser, because many phones share one carrier address. */
const RATE_LIMITS = {
  create: [{ ...TEN_MINUTES, perToken: 5, perIp: 25 }, { ...ONE_DAY, perToken: 20, perIp: 100 }],
  confirm: [{ ...TEN_MINUTES, perToken: 30, perIp: 150 }, { ...ONE_DAY, perToken: 100, perIp: 300 }],
  report: [{ ...ONE_DAY, perToken: 10, perIp: 50 }],
  delete: [{ ...TEN_MINUTES, perToken: 30, perIp: 150 }],
} satisfies Record<string, readonly AttemptWindow[]>;
/** So that one guest cannot fill one place's menu. */
const CREATES_PER_PLACE = { limit: 15, windowSeconds: ONE_DAY.seconds };

const idParamValidator = zValidator("param", z.object({ id: z.uuidv4() }), (result, c) => {
  if (!result.success) return c.json(dishPriceErrorBody("INVALID_ID"), 400);
});

const reportValidator = zValidator("json", ReportDishPriceInputSchema, (result, c) => {
  if (!result.success) return c.json(INVALID_INPUT, 400);
});

/** Strict, as every query of the community: a misspelled parameter is an error. */
const mineQueryValidator = zValidator("query", z.strictObject({ place_id: z.uuidv4() }), (result, c) => {
  if (!result.success) return c.json(dishPriceErrorBody("INVALID_QUERY"), 400);
});

/** While the feature is off, the list still answers, so that a client can tell "off" from an outage. */
const OFF: OwnDishPricesResponse = { mode: "off", items: [] };

export function createDishPriceRoutes(deps: DishPriceDeps) {
  const { config, repo, community, dishPrices, dishModerator, rateLimiter, cache, clock, logger } = deps;
  const { mode } = config.communityMenus;
  const requireAuthor = requireAuthorWith(config.reviews.hashSecretHex);

  /** First of all, so that a feature that is off says nothing else. */
  const whenOn = createMiddleware(async (c, next) => {
    if (mode !== "on") return c.json(dishPriceErrorBody("COMMUNITY_MENUS_UNAVAILABLE"), 503);
    await next();
  });

  const takeAttempt = (c: Context, action: keyof typeof RATE_LIMITS, authorHash: string) =>
    takeAttemptOf(c, { rateLimiter, reviews: config.reviews }, `dish-price-${action}`, RATE_LIMITS[action], authorHash);

  const servedSince = (): ServedSince => ({
    menus: new Date(clock.now() - MENU_SERVED_DAYS * DAY_MS),
    prices: new Date(clock.now() - DISH_PRICE_FRESH_DAYS * DAY_MS),
  });

  /**
   * After a committed write that changed what others see. A failure is logged, not thrown: the write is
   * committed, and cached answers expire on their own. Never food:epoch, which would empty every cache.
   */
  async function publishChange(reason: string): Promise<void> {
    try {
      await cache.bumpCommunityMenuEpoch(reason);
    } catch {
      logger.error({ reason }, "community menu epoch bump failed after a committed write; cached responses may lag");
    }
  }

  const priceBody = (row: OwnDishPriceRow) => DishPriceResponseSchema.parse({ dish_price: toOwnDishPrice(row) });

  /** A repeated client_id returns the first result. It belongs to one draft, so using it on another place is a mistake. */
  function answerRepeat(c: Context, row: OwnDishPriceRow, placeId: string) {
    if (row.place_id !== placeId) return c.json(INVALID_INPUT, 400);
    if (row.is_gone) return c.json(dishPriceErrorBody("DISH_PRICE_NOT_FOUND"), 404);
    return c.json(priceBody(row), 200);
  }

  /** The network of a confirmation or a report, or null when it is not known. */
  function networkHashOf(c: Context): string | null {
    const ip = requestIp(c, config.reviews.clientIpHeader);
    return ip === null ? null : reviewerHash(config.reviews.hashSecretHex, { ip });
  }

  /** What a confirmation and a report have to pass. Null: nothing refuses it. */
  async function refuseOutsider(c: Context, action: "confirm" | "report", id: string, authorHash: string) {
    const decision = await takeAttempt(c, action, authorHash);
    if (!decision.allowed) return rateLimited(c, decision.retryAfterSeconds);

    if (await community.isBanned(authorHash)) return c.json(dishPriceErrorBody("AUTHOR_BANNED"), 403);

    const owner = await dishPrices.findVisibleAuthor(id, servedSince());
    if (owner === null) return c.json(dishPriceErrorBody("DISH_PRICE_NOT_FOUND"), 404);
    return owner === authorHash ? c.json(dishPriceErrorBody("OWN_ITEM_NOT_ALLOWED"), 403) : null;
  }

  return new Hono()
    // The order of the checks is that of spec §5.1: the first failure answers.
    .post("/pins/food/:id/dish-prices", whenOn, detailParamValidator, requireAuthor, jsonGuard(INVALID_INPUT), createValidator(clock), async (c) => {
      const authorHash = c.get("authorHash");
      const { id } = c.req.valid("param");
      const { name, ...input } = c.req.valid("json");
      if (hasContactDetails(name) || hasContactDetails(input.option ?? "")) {
        return c.json(dishPriceErrorBody("DISH_TEXT_NOT_ALLOWED"), 400);
      }

      const decision = await takeAttempt(c, "create", authorHash);
      if (!decision.allowed) return rateLimited(c, decision.retryAfterSeconds);
      // A price of a merged place is stored on its survivor (contract §11 M2), so it is counted there too.
      const placeId = (await repo.findSurvivor(id)) ?? id;
      const atPlace = await rateLimiter.hit([
        { key: `dish-price-create-place:${ONE_DAY.name}:token:${authorHash}:${placeId}`, ...CREATES_PER_PLACE },
      ]);
      if (!atPlace.allowed) return rateLimited(c, atPlace.retryAfterSeconds);

      if (await community.isBanned(authorHash)) return c.json(dishPriceErrorBody("AUTHOR_BANNED"), 403);

      const since = servedSince();
      const repeated = await dishPrices.findOwnByClientId(authorHash, input.clientId, since);
      if (repeated !== null) return answerRepeat(c, repeated, placeId);

      const place = await dishPrices.findPlace(placeId, since);
      if (place === null) return c.json(errorBody("FOOD_PLACE_NOT_FOUND"), 404);

      if (place.has_official_menu) return c.json(dishPriceErrorBody("OFFICIAL_MENU_PRESENT"), 409);

      // Refused text is neither stored nor logged, and the guest never learns why.
      const moderation = await dishModerator.moderateDish({ name, option: input.option });
      if (moderation.action === "block") return c.json(dishPriceErrorBody("DISH_PRICE_REJECTED"), 400);

      const created = await dishPrices.create({
        ...input,
        authorHash,
        placeId,
        status: moderation.action === "review" ? "pending" : "approved",
        moderation: moderation.audit,
      }, since);
      if (created === null) {
        // A simultaneous request with the same client_id was first, or the place went away in the meantime.
        const first = await dishPrices.findOwnByClientId(authorHash, input.clientId, since);
        return first === null ? c.json(errorBody("FOOD_PLACE_NOT_FOUND"), 404) : answerRepeat(c, first, placeId);
      }
      if (created.isVisibleChange) await publishChange("dish_price_created");
      return c.json(priceBody(created.row), 201);
    })
    .get("/food/dish-prices/mine", privateRead, mineQueryValidator, async (c) => {
      if (mode === "off") return c.json(OFF, 200);
      const authorHash = authorHashOf(config.reviews.hashSecretHex, c.req.header("x-author-token"));
      if (authorHash === null) return c.json(dishPriceErrorBody("AUTHOR_TOKEN_REQUIRED"), 400);
      c.set("authorHash", authorHash);
      const { place_id: id } = c.req.valid("query");
      const rows = await dishPrices.findOwn(authorHash, (await repo.findSurvivor(id)) ?? id, servedSince());
      return c.json(OwnDishPricesResponseSchema.parse({ mode, items: rows.map(toOwnDishPrice) }), 200);
    })
    // It never moves an epoch: others see the newer date when their cached answer expires (spec §9.4).
    .put("/food/dish-prices/:id/confirmation", whenOn, idParamValidator, requireAuthor, async (c) => {
      const { id } = c.req.valid("param");
      const refusal = await refuseOutsider(c, "confirm", id, c.get("authorHash"));
      if (refusal !== null) return refusal;

      const { counted } = await dishPrices.confirm(id, c.get("authorHash"), networkHashOf(c));
      return c.json(ConfirmDishPriceResponseSchema.parse({ confirmed: true, counted }), 200);
    })
    .post("/food/dish-prices/:id/reports", whenOn, idParamValidator, requireAuthor, jsonGuard(INVALID_INPUT), reportValidator, async (c) => {
      const { id } = c.req.valid("param");
      const refusal = await refuseOutsider(c, "report", id, c.get("authorHash"));
      if (refusal !== null) return refusal;

      const { isHidden } = await dishPrices.report(id, {
        reporterHash: c.get("authorHash"), ipHash: networkHashOf(c), reason: c.req.valid("json").reason,
      });
      if (isHidden) await publishChange("dish_price_hidden");
      return c.json({ reported: true }, 200);
    })
    // In every mode, and for banned authors too: erasing one's own text is never refused (ADR-F12).
    .delete("/food/dish-prices/:id", idParamValidator, requireAuthor, async (c) => {
      const decision = await takeAttempt(c, "delete", c.get("authorHash"));
      if (!decision.allowed) return rateLimited(c, decision.retryAfterSeconds);

      const removed = await dishPrices.remove(c.req.valid("param").id, c.get("authorHash"));
      if (removed === null) return c.json(dishPriceErrorBody("DISH_PRICE_NOT_FOUND"), 404);
      if (!removed.isOwn) return c.json(dishPriceErrorBody("NOT_ITEM_AUTHOR"), 403);
      if (removed.wasVisible) await publishChange("dish_price_deleted");
      return c.body(null, 204);
    });
}
