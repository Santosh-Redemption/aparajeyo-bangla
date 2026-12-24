// Food Retrieval: searches the FoodSearchPort and turns the top results into numbered food Sources
// (contract §5.1) plus what the Composer may read about each one.
// ODbL: every Source carries the response's attribution_text. ADR-0009: review text is never
// requested, copied or rendered; the Composer sees only rating and view_count.
import type { ChatLang, Source } from "../../contract/schemas";
import { foodPlaceLink } from "../grounding/deepLinks";
import type { RetrievedSource } from "../grounding/sourceBlocks";
import { placeByPcode, type GazetteerPlace } from "../gazetteer/resolve";
import type {
  FoodCommunityMatchedDish,
  FoodMatchedDish,
  FoodSearchItem,
  FoodSearchParams,
  FoodSearchPort,
} from "./port";

/** How many Food results become Sources (ADR-0002: "top N shown"). */
export const FOOD_SOURCE_LIMIT = 5;

export interface FoodQuery {
  /** Free text for name matching in English, used when no cuisine or category is given. */
  query_en?: string | null;
  /** The same in Bangla script (ADR-0006: the Planner emits both). The Food API normalizes either. */
  query_bn?: string | null;
  cuisines?: FoodSearchParams["cuisine"];
  categories?: FoodSearchParams["category"];
  /** v0.8: the dish asked for (Bangla, English or Banglish). Sent as `dish`. */
  dish?: string | null;
  /** v0.8: the budget in whole taka. Sent as `max_price_bdt`. */
  max_price_bdt?: number | null;
  /** The Question asks which places have a menu, naming no dish or budget. */
  wants_menu?: boolean;
}

/** The v0.8 limits (CHATBOT_HANDOFF): a dish is 1-60 characters, a budget 10-50000 taka. */
const DISH_MAX_CHARS = 60;
const PRICE_MIN_BDT = 10;
const PRICE_MAX_BDT = 50_000;

const cleanDish = (dish: string | null | undefined): string | undefined => {
  const d = dish?.trim();
  return d && [...d].length <= DISH_MAX_CHARS ? d : undefined;
};

const cleanBudget = (price: number | null | undefined): number | undefined => {
  if (typeof price !== "number" || !Number.isFinite(price)) return undefined;
  const whole = Math.round(price);
  return whole >= PRICE_MIN_BDT && whole <= PRICE_MAX_BDT ? whole : undefined;
};

/**
 * "Which places have a menu?": Food has no such filter, so it is searched as "any price at all"
 * (the v0.8 ceiling). A dish or a budget is a narrower menu search of its own.
 */
export const isMenuListing = (query: FoodQuery) =>
  query.wants_menu === true && cleanDish(query.dish) === undefined && cleanBudget(query.max_price_bdt) === undefined;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "16 Nov 2026" in Bangladesh time (UTC+6, no DST), or null when the timestamp is unreadable. */
function bstDate(iso: string): string | null {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms + 6 * 3_600_000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "10 Dec 2026" from a community price's Bangladesh calendar day, or null unless it is a real YYYY-MM-DD. */
function bstDay(day: string | null | undefined): string | null {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ms = Date.parse(day);
  // Date.parse rolls 30 February into March: only a day that survives the round trip is real.
  return Number.isNaN(ms) || !new Date(ms).toISOString().startsWith(day) ? null : bstDate(day);
}

const COMMUNITY_CREDIT = { en: "Community-reported price", bn: "ব্যবহারকারীদের জানানো দাম" } as const;

export async function retrieveFood(
  port: FoodSearchPort,
  query: FoodQuery,
  scope: GazetteerPlace | null,
  firstN: number,
  lang: ChatLang,
): Promise<RetrievedSource[]> {
  const params: FoodSearchParams = { limit: FOOD_SOURCE_LIMIT };
  if (scope) params.district_id = scope.district_pcode;
  if (scope?.level === "adm3") params.upazila_id = scope.pcode;
  if (query.cuisines?.length) params.cuisine = query.cuisines;
  if (query.categories?.length) params.category = query.categories;
  const dish = cleanDish(query.dish);
  const maxPrice = isMenuListing(query) ? PRICE_MAX_BDT : cleanBudget(query.max_price_bdt);
  const menuSearch = dish !== undefined || maxPrice !== undefined;
  if (dish !== undefined) {
    params.dish = dish;
    // The default order is by name, which lets a fuzzy look-alike ("Raj Kachori" for "kacchi")
    // push out the exact dish. Food accepts relevance only with a dish or q.
    params.sort = "relevance";
  }
  if (maxPrice !== undefined) params.max_price_bdt = maxPrice;
  // A menu search is filtered by the dish and budget: cuisine, category or a name `q` would only
  // AND away places whose menu matches.
  if (menuSearch) {
    params.include_community = true;
    delete params.cuisine;
    delete params.category;
  } else if (!params.cuisine && !params.category) {
    // q in the Answer Language, else the other one. Food v0.5 takes a single q (no q_alt).
    const en = query.query_en?.trim();
    const bn = query.query_bn?.trim();
    const q = lang === "bn" ? bn || en : en || bn;
    if (q) params.q = q;
  }

  const response = await port.search(params);
  return response.items.slice(0, FOOD_SOURCE_LIMIT).map((item, i) => {
    const source: Source = {
      n: firstN + i,
      type: "food",
      id: item.id,
      title_en: item.name_en ?? item.name_bn!,
      title_bn: item.name_bn ?? item.name_en!,
      timestamp: null,
      district_id: item.district_id,
      deep_link: foodPlaceLink(item.id),
      attribution: response.attribution_text,
      category: item.category,
      rating: item.rating,
      dataset_version: response.dataset_version,
    };
    return { source, content: composerContent(item, lang, menuSearch) };
  });
}

function composerContent(item: FoodSearchItem, lang: ChatLang, menuSearch: boolean) {
  const name = lang === "bn" ? (item.name_bn ?? item.name_en) : (item.name_en ?? item.name_bn);
  const placeName = (pcode: string | null) => {
    const place = pcode ? placeByPcode(pcode) : undefined;
    return place ? (lang === "bn" ? place.name_bn : place.name_en) : null;
  };
  return {
    ...priceContent(item, lang, menuSearch),
    name,
    category: item.category,
    cuisines: item.cuisines,
    rating: item.rating,
    view_count: item.view_count,
    district: placeName(item.district_id),
    area: placeName(item.upazila_id),
  };
}

/**
 * What the Composer may say about prices (CHATBOT_HANDOFF v0.8, v0.9), rendered with a ready-made BST
 * date and credit so no price is quoted without them. The two tiers never share a field: a place with
 * matched_dishes (the brand's own menu) gets those only, else its community_dishes (guest reports). A menu
 * search with neither says so explicitly; a plain search adds nothing.
 */
function priceContent(item: FoodSearchItem, lang: ChatLang, menuSearch: boolean) {
  if (!menuSearch) return {};
  if (item.matched_dishes?.length) {
    const matched = menuContent(item.matched_dishes, lang);
    if (matched.length) return { matched_dishes: matched };
  } else {
    const community = communityContent(item.community_dishes ?? [], lang);
    if (community.length) return { community_dishes: community };
  }
  return { menu_price: "not available" };
}

const dishName = (d: { name_en: string | null; name_bn: string | null }, lang: ChatLang) =>
  lang === "bn" ? (d.name_bn ?? d.name_en) : (d.name_en ?? d.name_bn);

function menuContent(dishes: FoodMatchedDish[], lang: ChatLang) {
  return dishes.flatMap((d) => {
    const seenOn = bstDate(d.observed_at);
    if (seenOn === null) return [];
    return [
      {
        dish: dishName(d, lang),
        option: d.option,
        servings: d.servings,
        price_bdt: d.price_bdt,
        seen_on: seenOn,
        menu_credit: `Menu: ${d.brand} website`,
        prices_may_vary: d.prices_may_vary,
      },
    ];
  });
}

/** Fields are picked one by one: a community price can never carry a brand or menu credit. */
function communityContent(dishes: FoodCommunityMatchedDish[], lang: ChatLang) {
  return dishes.flatMap((d) => {
    const seenOn = bstDay(d.observed_on);
    if (seenOn === null) return [];
    const earlierOn = bstDay(d.earlier_observed_on);
    const changed = typeof d.earlier_price_bdt === "number" && d.earlier_price_bdt !== d.price_bdt;
    return [
      {
        dish: dishName(d, lang),
        option: d.option,
        servings: d.servings,
        price_bdt: d.price_bdt,
        seen_on: seenOn,
        confirmations: d.confirmations,
        community_credit: COMMUNITY_CREDIT[lang],
        ...(changed && {
          earlier_price_bdt: d.earlier_price_bdt,
          ...(earlierOn && { earlier_seen_on: earlierOn }),
        }),
      },
    ];
  });
}
