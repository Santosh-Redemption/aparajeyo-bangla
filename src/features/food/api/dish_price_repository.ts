// All SQL of the community dish prices' write routes and of "mine" (spec v0.9 §5). Rows are mapped to DTOs in
// mappers.ts. Nothing here writes public.*, and the menu tables are only read.
import type { DishCategory, DishPriceReportReason, DishPriceState } from "../types";
import { DISH_PRICE_FRESH_DAYS, MENU_SERVED_DAYS } from "../contract/enums";
import type { Clock } from "./clock";
import type { PgPool } from "./db";
import type { ModerationAudit } from "./moderation";
import { isFreshPriceOf, isNotBannedOf, servedMenuItemsOf } from "./repository";

/** Since when something must have been confirmed to be served, by the API's clock, never SQL now(). */
export interface ServedSince {
  /** Official menus: 60 days (v0.8). */
  menus: Date;
  /** Community prices: 90 days. */
  prices: Date;
}

export function servedSinceAt(clock: Clock): ServedSince {
  const daysAgo = (days: number) => new Date(clock.now() - days * 86_400_000);
  return { menus: daysAgo(MENU_SERVED_DAYS), prices: daysAgo(DISH_PRICE_FRESH_DAYS) };
}

/** A row of ugc.community_dish_prices as its author sees it. The CHECK constraints of 0028 enforce the types. */
export interface OwnDishPriceRow {
  id: string;
  place_id: string;
  category: DishCategory;
  name_en: string | null;
  name_bn: string | null;
  option: string | null;
  servings: number | null;
  price_bdt: number;
  observed_on: string;
  state: DishPriceState;
  created_at: string;
  /** Deleted by its author, or purged: no longer there for anyone. Never sent. */
  is_gone: boolean;
}

/** A price that passed every check, ready to be stored. */
export interface NewDishPrice {
  clientId: string;
  authorHash: string;
  placeId: string;
  category: DishCategory;
  nameEn: string | null;
  nameBn: string | null;
  /** Groups the reports of one dish. */
  dishKey: string;
  dishNameNorm: string;
  option: string | null;
  servings: number | null;
  priceBdt: number;
  observedOn: string;
  status: "approved" | "pending";
  moderation: ModerationAudit;
}

export interface NewDishPriceReport {
  reporterHash: string;
  /** Null when the address is not known: such a report never counts as another network. */
  ipHash: string | null;
  reason: DishPriceReportReason;
}

/** Thrown inside `create` to roll its transaction back. */
const PLACE_GONE = Symbol("place gone");

/** The most prices of one author at one place that "mine" lists. */
const OWN_PRICES_MAX = 50;

export function createDishPriceRepository(sql: PgPool) {
  /** Rule P1: whether the place `placeId` (SQL) serves an official menu, which closes its community prices. */
  const hasOfficialMenu = (placeId: ReturnType<PgPool>, since: ServedSince) => sql`
    EXISTS (SELECT 1 FROM ${servedMenuItemsOf(sql, since.menus)} WHERE l.place_id = ${placeId})`;

  const isVisiblePlace = () => sql`p.overlay_type = 'food' AND p.is_active AND NOT p.is_hidden`;

  const isFresh = (since: ServedSince) => isFreshPriceOf(sql, since.prices);

  /** The first reason why others do not see the price decides its state. */
  const ownColumns = (since: ServedSince) => sql`
    d.id, d.place_id, d.category, d.dish_name_en AS name_en, d.dish_name_bn AS name_bn, d.option, d.servings,
    d.price_bdt, to_char(d.observed_on, 'YYYY-MM-DD') AS observed_on,
    CASE WHEN d.moderation_status = 'rejected' THEN 'removed'
         WHEN d.superseded_at IS NOT NULL THEN 'superseded'
         WHEN d.moderation_status = 'pending' THEN 'pending'
         WHEN ${hasOfficialMenu(sql`d.place_id`, since)} THEN 'hidden_by_official'
         WHEN NOT ${isFresh(since)} THEN 'stale'
         ELSE 'published' END AS state,
    to_char(d.created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD"T"HH24:MI:SS"+06:00"') AS created_at,
    (d.deleted_at IS NOT NULL OR d.purged_at IS NOT NULL) AS is_gone`;

  return {
    /** The price this author stored with a client_id, whatever became of it. */
    async findOwnByClientId(authorHash: string, clientId: string, since: ServedSince): Promise<OwnDishPriceRow | null> {
      const [row] = await sql<OwnDishPriceRow[]>`
        SELECT ${ownColumns(since)} FROM ugc.community_dish_prices d
        WHERE d.author_token_hash = ${authorHash} AND d.client_id = ${clientId}`;
      return row ?? null;
    },

    /** A visible place, and whether rule P1 closes it. Null: there is none. */
    async findPlace(placeId: string, since: ServedSince): Promise<{ has_official_menu: boolean } | null> {
      const [row] = await sql<{ has_official_menu: boolean }[]>`
        SELECT ${hasOfficialMenu(sql`p.id`, since)} AS has_official_menu
        FROM places p WHERE p.id = ${placeId} AND ${isVisiblePlace()}`;
      return row ?? null;
    },

    /**
     * Stores a price, and whether others see a difference. The author's own live price of the same dish is superseded by it. Null: nothing was
     * stored, because a simultaneous request with the same client_id was first, or the place went away.
     */
    async create(price: NewDishPrice, since: ServedSince): Promise<{ row: OwnDishPriceRow; isVisibleChange: boolean } | null> {
      const m = price.moderation;
      return await sql.begin(async (tx) => {
        // One draft at a time, and always before the dish, so that two requests never wait for each other.
        await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`${price.authorHash}:${price.clientId}`}, 0))`;
        await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`${price.authorHash}:${price.placeId}:${price.dishKey}`}, 0))`;
        // Before anything is superseded: a repeat must not supersede the row it repeats.
        const isStorable = await tx`
          SELECT 1 FROM places p
          WHERE p.id = ${price.placeId} AND ${isVisiblePlace()} AND NOT EXISTS (
            SELECT 1 FROM ugc.community_dish_prices d
            WHERE d.author_token_hash = ${price.authorHash} AND d.client_id = ${price.clientId})`;
        if (isStorable.length === 0) return null;

        // First out of the way: one author has one live price of a dish (community_dish_prices_one_live_idx).
        const [older] = await tx<{ id: string; moderation_status: string }[]>`
          UPDATE ugc.community_dish_prices SET superseded_at = now()
          WHERE place_id = ${price.placeId} AND dish_key = ${price.dishKey} AND author_token_hash = ${price.authorHash}
            AND superseded_at IS NULL AND deleted_at IS NULL AND purged_at IS NULL AND moderation_status <> 'rejected'
          RETURNING id, moderation_status`;
        const [created] = await tx<{ id: string }[]>`
          INSERT INTO ugc.community_dish_prices (
            client_id, place_id, category, dish_name_en, dish_name_bn, dish_key, dish_name_norm, option, servings,
            price_bdt, observed_on, author_token_hash, moderation_status, moderation_source, moderation_category,
            moderation_confidence, moderation_reason, moderation_judge, moderation_degraded)
          VALUES (
            ${price.clientId}, ${price.placeId}, ${price.category}, ${price.nameEn}, ${price.nameBn}, ${price.dishKey},
            ${price.dishNameNorm}, ${price.option}, ${price.servings}, ${price.priceBdt}, ${price.observedOn},
            ${price.authorHash}, ${price.status}, ${m.source}, ${m.category}, ${m.confidence}, ${m.reason}, ${m.judge},
            ${m.degraded})
          RETURNING id`;
        // The INSERT waits for a merge_places() that holds the place, and then lands on the merged one.
        const isStillThere = await tx`SELECT 1 FROM places p WHERE p.id = ${price.placeId} AND ${isVisiblePlace()}`;
        if (isStillThere.length === 0) throw PLACE_GONE;
        if (older !== undefined) {
          await tx`UPDATE ugc.community_dish_prices SET superseded_by = ${created!.id} WHERE id = ${older.id}`;
        }
        const [row] = await tx<OwnDishPriceRow[]>`
          SELECT ${ownColumns(since)} FROM ugc.community_dish_prices d WHERE d.id = ${created!.id}`;
        return { row: row!, isVisibleChange: price.status === "approved" || older?.moderation_status === "approved" };
      }).catch((error: unknown) => {
        if (error === PLACE_GONE) return null;
        throw error;
      });
    },

    /** The author's prices at a place, whatever became of them, except deleted and purged ones. Newest first. */
    async findOwn(authorHash: string, placeId: string, since: ServedSince): Promise<OwnDishPriceRow[]> {
      return await sql<OwnDishPriceRow[]>`
        SELECT ${ownColumns(since)} FROM ugc.community_dish_prices d
        WHERE d.author_token_hash = ${authorHash} AND d.place_id = ${placeId}
          AND d.deleted_at IS NULL AND d.purged_at IS NULL
        ORDER BY d.created_at DESC, d.id
        LIMIT ${OWN_PRICES_MAX}`;
    },

    /** Whose price it is, if everyone may see it now; null when not. */
    async findVisibleAuthor(id: string, since: ServedSince): Promise<string | null> {
      const [row] = await sql<{ author_token_hash: string }[]>`
        SELECT d.author_token_hash
        FROM ugc.community_dish_prices d
        JOIN places p ON p.id = d.place_id AND ${isVisiblePlace()}
        WHERE d.id = ${id} AND d.moderation_status = 'approved' AND d.deleted_at IS NULL AND d.purged_at IS NULL
          AND d.superseded_at IS NULL AND ${isFresh(since)} AND ${isNotBannedOf(sql)}
          AND NOT ${hasOfficialMenu(sql`d.place_id`, since)}`;
      return row?.author_token_hash ?? null;
    },

    /** Stores "still accurate", once per token. A trigger decides whether it counts; a repeat never does. */
    async confirm(id: string, confirmerHash: string, ipHash: string | null): Promise<{ counted: boolean }> {
      const [row] = await sql<{ counted: boolean }[]>`
        INSERT INTO ugc.community_dish_confirmations (dish_price_id, confirmer_token_hash, confirmer_ip_hash)
        VALUES (${id}, ${confirmerHash}, ${ipHash})
        ON CONFLICT (dish_price_id, confirmer_token_hash) DO NOTHING
        RETURNING counted`;
      return row ?? { counted: false };
    },

    /**
     * Stores a report. A repeat by the same reporter replaces the reason, the network and the time. A trigger
     * hides the price when enough people reported it; `isHidden` says whether it is hidden now.
     */
    async report(id: string, report: NewDishPriceReport): Promise<{ isHidden: boolean }> {
      await sql`
        INSERT INTO ugc.community_dish_reports (dish_price_id, reporter_token_hash, reporter_ip_hash, reason)
        VALUES (${id}, ${report.reporterHash}, ${report.ipHash}, ${report.reason})
        ON CONFLICT (dish_price_id, reporter_token_hash) DO UPDATE
          SET reason = excluded.reason, reporter_ip_hash = excluded.reporter_ip_hash, created_at = now()`;
      // Another statement: the one above does not see what its trigger did.
      const [row] = await sql<{ is_hidden: boolean }[]>`
        SELECT moderation_status = 'pending' AS is_hidden FROM ugc.community_dish_prices WHERE id = ${id}`;
      return { isHidden: row?.is_hidden ?? false };
    },

    /**
     * Erases the author's text for good, whatever became of the price; the second time changes nothing.
     * `wasVisible` says whether others may have seen it until now. Null: there is no such price.
     */
    async remove(id: string, authorHash: string): Promise<{ isOwn: boolean; wasVisible: boolean } | null> {
      const [row] = await sql<{ is_own: boolean; was_visible: boolean }[]>`
        WITH target AS (
          SELECT id, author_token_hash = ${authorHash} AS is_own,
                 (moderation_status = 'approved' AND superseded_at IS NULL AND deleted_at IS NULL AND purged_at IS NULL) AS was_visible
          FROM ugc.community_dish_prices WHERE id = ${id}
          FOR UPDATE
        ), erased AS (
          UPDATE ugc.community_dish_prices d
          SET dish_name_en = NULL, dish_name_bn = NULL, dish_key = NULL, dish_name_norm = NULL, dish_name_roman = NULL,
              option = NULL, moderation_reason = NULL, deleted_at = coalesce(d.deleted_at, now())
          FROM target t WHERE d.id = t.id AND t.is_own
        )
        SELECT is_own, was_visible FROM target`;
      return row === undefined ? null : { isOwn: row.is_own, wasVisible: row.was_visible };
    },
  };
}

export type DishPriceRepository = ReturnType<typeof createDishPriceRepository>;
