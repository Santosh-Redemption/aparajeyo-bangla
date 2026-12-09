// In-memory FoodSearchPort: filters a fixed catalogue the way the Food v0.5 proposal filters
// (§2.2: filters AND-ed, values inside one filter OR-ed), keeps the catalogue order, and
// records every call. No network, deterministic.
import type { FoodSearchParams, FoodSearchPort, FoodSearchResponse } from "./port";

export interface FakeFoodSearch extends FoodSearchPort {
  /** Every search() request in call order. */
  calls: FoodSearchParams[];
}

const EMPTY: FoodSearchResponse = {
  total_count: 0,
  truncated: false,
  dataset_version: "2026-11-01",
  attribution_text: "© OpenStreetMap contributors, Overture Maps Foundation",
  items: [],
};

export function inMemoryFoodSearch(catalogue: FoodSearchResponse = EMPTY): FakeFoodSearch {
  const calls: FoodSearchParams[] = [];
  return {
    calls,
    async search(params) {
      calls.push(params);
      const matches = catalogue.items.filter(
        (item) =>
          (!params.district_id || item.district_id === params.district_id) &&
          (!params.upazila_id || item.upazila_id === params.upazila_id) &&
          (!params.category?.length || params.category.includes(item.category)) &&
          (!params.cuisine?.length || params.cuisine.some((c) => item.cuisines.includes(c))),
      );
      const items = matches.slice(0, params.limit);
      return { ...catalogue, items, total_count: items.length, truncated: matches.length > items.length };
    },
  };
}
