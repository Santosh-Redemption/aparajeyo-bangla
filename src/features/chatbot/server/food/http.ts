// FoodSearchPort over HTTP: Food v0.5 GET /api/v1/food/search (Docs repo:
// contracts/rag_chatbot/food_v0.5_search_proposal.md §2). Failures become UpstreamError("food").
import { commaList, getJson, UpstreamError, type UpstreamOptions } from "../upstream/http";
import type { FoodSearchPort, FoodSearchResponse } from "./port";

export function foodHttp(options: UpstreamOptions): FoodSearchPort {
  return {
    async search(params) {
      const { body } = await getJson("food", options, "api/v1/food/search", {
        q: params.q,
        dish: params.dish,
        max_price_bdt: params.max_price_bdt === undefined ? undefined : String(params.max_price_bdt),
        include_community: params.include_community ? "true" : undefined,
        district_id: params.district_id,
        upazila_id: params.upazila_id,
        category: commaList(params.category),
        cuisine: commaList(params.cuisine),
        sort: params.sort,
        limit: String(params.limit),
      });
      return checked(body);
    },
  };
}

/** Only the fields Retrieval relies on are checked; extra fields are the Food track's to add. */
function checked(body: unknown): FoodSearchResponse {
  const r = body as Partial<FoodSearchResponse> | null;
  if (!r || !Array.isArray(r.items) || typeof r.attribution_text !== "string" || typeof r.dataset_version !== "string") {
    throw new UpstreamError("food", "response off contract");
  }
  return r as FoodSearchResponse;
}
