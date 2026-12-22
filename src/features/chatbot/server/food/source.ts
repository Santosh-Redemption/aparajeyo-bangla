// Food Retrieval: searches the FoodSearchPort and turns the top results into numbered food Sources
// (contract §5.1) plus what the Composer may read about each one.
// ODbL: every Source carries the response's attribution_text. ADR-0009: review text is never
// requested, copied or rendered; the Composer sees only rating and view_count.
import type { ChatLang, Source } from "../../contract/schemas";
import { foodPlaceLink } from "../grounding/deepLinks";
import type { RetrievedSource } from "../grounding/sourceBlocks";
import { placeByPcode, type GazetteerPlace } from "../gazetteer/resolve";
import type { FoodMatchedDish, FoodSearchItem, FoodSearchParams, FoodSearchPort } from "./port";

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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "16 Nov 2026" in Bangladesh time (UTC+6, no DST), or null when the timestamp is unreadable. */
function bstDate(iso: string): string | null {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms + 6 * 3_600_000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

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
  const maxPrice = cleanBudget(query.max_price_bdt);
  const menuSearch = dish !== undefined || maxPrice !== undefined;
  if (dish !== undefined) params.dish = dish;
  if (maxPrice !== undefined) params.max_price_bdt = maxPrice;
  // A menu search is filtered by the dish and budget: cuisine, category or a name `q` would only
  // AND away places whose menu matches.
  if (menuSearch) {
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
    ...menuContent(item.matched_dishes, lang, menuSearch),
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
 * What the Composer may say about prices (CHATBOT_HANDOFF v0.8): only matched_dishes, rendered with a
 * ready-made BST date and credit so no price is quoted without them. A menu search whose place has no
 * matched dish says so explicitly; a plain search adds nothing.
 */
function menuContent(dishes: FoodMatchedDish[] | undefined, lang: ChatLang, menuSearch: boolean) {
  if (!menuSearch) return {};
  if (!dishes?.length) return { menu_price: "not available" };
  const matched = dishes.flatMap((d) => {
    const seenOn = bstDate(d.observed_at);
    if (seenOn === null) return [];
    return [
      {
        dish: lang === "bn" ? (d.name_bn ?? d.name_en) : (d.name_en ?? d.name_bn),
        option: d.option,
        servings: d.servings,
        price_bdt: d.price_bdt,
        seen_on: seenOn,
        menu_credit: `Menu: ${d.brand} website`,
        prices_may_vary: d.prices_may_vary,
      },
    ];
  });
  return matched.length ? { matched_dishes: matched } : { menu_price: "not available" };
}
