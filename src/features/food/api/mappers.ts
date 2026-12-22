// Pure row-to-DTO mapping.
import type {
  CommunityMenusMode, CommunityPlaceCard, FoodCommunityDish, FoodCommunityMatchedDish, FoodCommunityMenu, FoodMenu,
  FoodMenuItem, FoodPhoto, FoodPinDetail, FoodPinFeature, FoodPinsFeatureCollection, FoodPlaceMenuResponse, FoodReview,
  FoodReviewsResponse, FoodSearchEcho, FoodSearchItem, FoodSearchResponse, OwnDishPrice,
} from "../types";
import { DISH_CATEGORIES, PLACE_SOURCES } from "../contract/enums";
import { attributionText, chainOf, toAttribution } from "./attribution";
import type { PlaceCardRow } from "./community_repository";
import type { OwnDishPriceRow } from "./dish_price_repository";
import type { ImgproxySigner } from "./imgproxy";
import {
  type CommunityDishRow, type MenuRow, pinLimit, type PhotoRow, type PinRow, type PinScope, type PlaceRow, type ReviewRow,
  type ReviewStatsRow, type SearchRow, type VideoRow,
} from "./repository";


function formatOsmAddress(tags: Record<string, unknown>): string | null {
  if (typeof tags["addr:full"] === "string" && tags["addr:full"].trim()) {
    return tags["addr:full"].trim();
  }
  const parts = [
    tags["addr:housenumber"],
    tags["addr:street"],
    tags["addr:suburb"],
    tags["addr:city"],
    tags["addr:postcode"],
  ].filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  return parts.length > 0 ? parts.join(", ") : null;
}

/** The first of `keys` that holds a string tag. */
function firstTag(tags: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = tags[key];
    if (typeof value === "string") return value;
  }
  return null;
}

function toPhoto(row: PhotoRow, signer: ImgproxySigner): FoodPhoto {
  return {
    thumb_url: signer.sign(row.s3_key, 320),
    url: signer.sign(row.s3_key, 1280),
    width: row.width,
    height: row.height,
    source: row.source,
    credit: {
      author: row.author,
      license: row.license,
      license_url: row.license_url,
      source_page_url: row.source_page_url,
    },
  };
}

export function toFoodReview(row: ReviewRow): FoodReview {
  return {
    id: row.id,
    place_id: row.place_id,
    author_name: row.author_name,
    rating: row.rating,
    comment: row.comment,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function toReviewsResponse(placeId: string, stats: ReviewStatsRow, rows: ReviewRow[]): FoodReviewsResponse {
  return {
    place_id: placeId,
    ...toReviewStats(stats),
    total_count: stats.review_count,
    reviews: rows.map(toFoodReview),
  };
}

/** Contract v0.3: no approved reviews is null/null, never 0 (keeps v0.2 consumers and mocks valid). */
export function toReviewStats(row: ReviewStatsRow): { rating: number | null; review_count: number | null } {
  return row.review_count === 0
    ? { rating: null, review_count: null }
    : { rating: row.review_avg, review_count: row.review_count };
}

export function toPinDetail(
  row: PlaceRow & ReviewStatsRow,
  photos: PhotoRow[],
  videos: VideoRow[],
  signer: ImgproxySigner,
): FoodPinDetail {
  const osm = row.source === "osm";
  const ownChain = chainOf(row.source, row.source_id);
  const own = toAttribution(row.source, row.source_license, ownChain);
  // One credit per contributing source, license and chain, in PLACE_SOURCES order, never repeating the place's own.
  const contributed = [...row.contributors]
    .sort(
      (a, b) =>
        PLACE_SOURCES.indexOf(a.source) - PLACE_SOURCES.indexOf(b.source) ||
        a.license.localeCompare(b.license) ||
        (a.chain ?? "").localeCompare(b.chain ?? ""),
    )
    .filter((c) => c.source !== row.source || c.license !== row.source_license || c.chain !== ownChain)
    .map((c) => toAttribution(c.source, c.license, c.chain));
  const enrichedByOverture = osm && row.contributors.some((c) => c.source === "overture");
  return {
    id: row.id,
    pin_type: "food_poi",
    district_id: row.district_id,
    district_name_en: row.district_name_en,
    district_name_bn: row.district_name_bn,
    upazila_id: row.upazila_id,
    upazila_name_en: row.upazila_name_en,
    upazila_name_bn: row.upazila_name_bn,
    coordinates: [row.lng, row.lat],
    name_en: row.name_en,
    name_bn: row.name_bn,
    category: row.category,
    cuisines: row.cuisines,
    description_en: firstTag(row.tags, "description:en"),
    description_bn: firstTag(row.tags, "description:bn"),
    address_en: formatOsmAddress(row.tags),
    address_bn: firstTag(row.tags, "addr:full:bn"),
    opening_hours: firstTag(row.tags, "opening_hours"),
    phone: firstTag(row.tags, "phone", "contact:phone"),
    website: firstTag(row.tags, "website", "contact:website"),
    photos: photos.map((photo) => toPhoto(photo, signer)),
    // Taken from the hydrated rows, so a match changed between the two queries cannot split them.
    youtube_video_ids: videos.map((v) => v.video_id),
    videos,
    source: row.source,
    source_id: row.source_id,
    osm_attribution: enrichedByOverture
      ? {
          // ADR-F09 (A0): an OSM place that took Overture values credits both.
          text: "© OpenStreetMap contributors, © Overture Maps Foundation",
          url: "https://www.openstreetmap.org/copyright",
          license: `${row.source_license}; CDLA-Permissive-2.0`,
        }
      : {
          text: osm ? "© OpenStreetMap contributors" : "© Overture Maps Foundation",
          url: osm ? "https://www.openstreetmap.org/copyright" : "https://overturemaps.org/",
          license: row.source_license,
        },
    attributions: [own, ...contributed],
    ...toReviewStats(row),
    view_count: row.view_count,
    updated_at: row.updated_at,
    has_menu: row.has_menu,
  };
}

function toPinFeature(row: PinRow, signer: ImgproxySigner): FoodPinFeature {
  return {
    type: "Feature",
    id: row.id,
    geometry: { type: "Point", coordinates: [row.lng, row.lat] },
    properties: {
      id: row.id,
      pin_type: "food_poi",
      district_id: row.district_id,
      upazila_id: row.upazila_id,
      name_en: row.name_en,
      name_bn: row.name_bn,
      category: row.category,
      has_video: row.has_video,
      thumbnail_url: row.thumb_s3_key === null ? null : signer.sign(row.thumb_s3_key, 320),
      source: row.source,
      view_count: row.view_count,
      rating: row.rating,
    },
  };
}

/** The place that a community post or reply tags (contract v0.7). */
export function toPlaceCard(row: PlaceCardRow, signer: ImgproxySigner): CommunityPlaceCard {
  return {
    id: row.id,
    district_id: row.district_id,
    name_en: row.name_en,
    name_bn: row.name_bn,
    category: row.category,
    thumbnail_url: row.thumb_s3_key === null ? null : signer.sign(row.thumb_s3_key, 320),
    rating: row.rating,
    coordinates: [row.lng, row.lat],
    attribution_text: attributionText(row.credits),
  };
}

export function toCollection(
  rows: PinRow[],
  context: { scope: PinScope; datasetVersion: string; signer: ImgproxySigner; limit?: number },
): FoodPinsFeatureCollection {
  // Truncated: more pins matched than the response may hold, because of the scope's cap or the limit.
  const cap = pinLimit(context.scope, context.limit);
  const truncated = rows.length > cap;
  const kept = rows.slice(0, cap);
  const features = kept.map((row) => toPinFeature(row, context.signer));
  return {
    type: "FeatureCollection",
    metadata: {
      overlay: "food",
      district_id: context.scope.kind === "district" ? context.scope.id : null,
      total_count: features.length,
      truncated,
      dataset_version: context.datasetVersion,
      attribution_text: attributionText(kept.flatMap((row) => row.credits)),
    },
    features,
  };
}

/** GET /api/v1/food/search (contract v0.5). Rows hold up to limit + 1 results: the extra one means truncated. */
export function toSearchResponse(
  rows: SearchRow[],
  context: { query: FoodSearchEcho; datasetVersion: string; signer: ImgproxySigner },
): FoodSearchResponse {
  const kept = rows.slice(0, context.query.limit);
  const dishFilter = context.query.dish !== undefined || context.query.max_price_bdt !== undefined;
  const items = kept.map((row): FoodSearchItem => {
    const { geometry, properties } = toPinFeature(row, context.signer);
    const item: FoodSearchItem = {
      ...properties, coordinates: geometry.coordinates, cuisines: row.cuisines, score: row.score,
    };
    // v0.8: only when a dish filter was sent, so a v0.5 response is unchanged.
    const official: FoodSearchItem = dishFilter ? { ...item, matched_dishes: row.matched_dishes ?? [] } : item;
    // v0.9: the column is selected only for include_community. Its prices stay out of matched_dishes (D3).
    if (row.community_dishes === undefined) return official;
    const community = (row.community_dishes ?? []).map((dish): FoodCommunityMatchedDish => ({ tier: "community", ...dish }));
    return { ...official, community_dishes: community };
  });
  return {
    query: context.query,
    total_count: items.length,
    truncated: rows.length > context.query.limit,
    dataset_version: context.datasetVersion,
    attribution_text: attributionText(kept.flatMap((row) => row.credits)),
    items,
  };
}

/**
 * v0.8 (spec §9.1): a place's menus from its served item rows (repository.findMenu order: outlet menus
 * first, then page order). Sections keep page order; items in a section go cheapest first.
 */
export function toPlaceMenu(placeId: string, rows: MenuRow[], mergedFrom?: string): FoodPlaceMenuResponse {
  const menus = new Map<string, FoodMenu>();
  for (const row of rows) {
    const { menu_source_id: id, brand, scope, prices_may_vary: mayVary, menu_url: url, menu_observed_at: seen } = row;
    if (id === null || brand === null || scope === null || mayVary === null || url === null || seen === null) continue;
    if (row.price_bdt === null || row.observed_at === null) continue;
    let menu = menus.get(id);
    if (menu === undefined) {
      menu = {
        menu_source_id: id, brand, brand_bn: row.brand_bn, scope, outlet_label: row.outlet_label,
        prices_may_vary: mayVary, source_url: url, observed_at: seen,
        attribution: { text: `Menu: ${brand} website`, url, license: "first-party-facts" },
        sections: [],
      };
      menus.set(id, menu);
    }
    const item: FoodMenuItem = {
      category: row.category, name_en: row.name_en, name_bn: row.name_bn, option: row.option, servings: row.servings,
      price_bdt: row.price_bdt, observed_at: row.observed_at,
    };
    // Rows come in page order, so a section's place is that of its first item.
    const section = menu.sections.find((s) => s.category === row.category);
    if (section === undefined) menu.sections.push({ category: row.category, items: [item] });
    else section.items.push(item);
  }
  for (const menu of menus.values()) {
    // Stable: equal prices keep page order.
    for (const section of menu.sections) section.items.sort((a, b) => a.price_bdt - b.price_bdt);
  }
  return { place_id: placeId, ...(mergedFrom === undefined ? {} : { merged_from: mergedFrom }), menus: [...menus.values()] };
}

/**
 * v0.9 (spec §7.1): the community part of a place's menu. `rows` come cheapest first; sections keep
 * DishCategory order. An official menu closes the tier (rule P1), and mode "off" shows nothing.
 */
export function toCommunityMenu(
  rows: CommunityDishRow[],
  context: { mode: CommunityMenusMode; hasOfficialMenu: boolean },
): FoodCommunityMenu {
  const { mode, hasOfficialMenu } = context;
  const closedByOfficial = mode !== "off" && hasOfficialMenu;
  const closedReason = closedByOfficial ? "official_menu" : mode === "on" ? null : "mode";
  const shown = mode === "off" || closedByOfficial ? [] : rows;
  return {
    mode,
    accepts_submissions: closedReason === null,
    closed_reason: closedReason,
    sections: DISH_CATEGORIES.flatMap((category) => {
      const items = shown
        .filter((row) => row.category === category)
        .map((row): FoodCommunityDish => ({ tier: "community", ...row }));
      return items.length === 0 ? [] : [{ category, items }];
    }),
    attribution: { text: "Community-reported prices", text_bn: "ব্যবহারকারীর দেওয়া দাম", license: "community-ugc" },
  };
}

/** v0.9: an author's own price. The text of a removed one is never sent, even if its row still holds it. */
export function toOwnDishPrice(row: OwnDishPriceRow): OwnDishPrice {
  const hasText = row.state !== "removed";
  return {
    id: row.id,
    place_id: row.place_id,
    category: row.category,
    name_en: hasText ? row.name_en : null,
    name_bn: hasText ? row.name_bn : null,
    option: hasText ? row.option : null,
    servings: row.servings,
    price_bdt: row.price_bdt,
    observed_on: row.observed_on,
    state: row.state,
    created_at: row.created_at,
  };
}
