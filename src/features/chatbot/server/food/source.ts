// Food Retrieval: searches the FoodSearchPort and turns the top results into numbered food Sources
// (contract §5.1) plus what the Composer may read about each one.
// ODbL: every Source carries the response's attribution_text. ADR-0009: review text is never
// requested, copied or rendered; the Composer sees only rating and view_count.
import type { ChatLang, Source } from "../../contract/schemas";
import { foodPlaceLink } from "../grounding/deepLinks";
import type { RetrievedSource } from "../grounding/sourceBlocks";
import { placeByPcode, type GazetteerPlace } from "../gazetteer/resolve";
import type { FoodSearchItem, FoodSearchParams, FoodSearchPort } from "./port";

/** How many Food results become Sources (ADR-0002: "top N shown"). */
export const FOOD_SOURCE_LIMIT = 5;

export interface FoodQuery {
  /** Free text for name matching in English, used when no cuisine or category is given. */
  query_en?: string | null;
  /** The same in Bangla script (ADR-0006: the Planner emits both). The Food API normalizes either. */
  query_bn?: string | null;
  cuisines?: FoodSearchParams["cuisine"];
  categories?: FoodSearchParams["category"];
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
  if (!params.cuisine && !params.category) {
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
    return { source, content: composerContent(item, lang) };
  });
}

function composerContent(item: FoodSearchItem, lang: ChatLang) {
  const name = lang === "bn" ? (item.name_bn ?? item.name_en) : (item.name_en ?? item.name_bn);
  const placeName = (pcode: string | null) => {
    const place = pcode ? placeByPcode(pcode) : undefined;
    return place ? (lang === "bn" ? place.name_bn : place.name_en) : null;
  };
  return {
    name,
    category: item.category,
    cuisines: item.cuisines,
    rating: item.rating,
    view_count: item.view_count,
    district: placeName(item.district_id),
    area: placeName(item.upazila_id),
  };
}
