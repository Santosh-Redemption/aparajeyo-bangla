// In-memory NewsSearchPort: filters a fixed cluster list the way the News v2.4 proposal pre-filters
// (§2.1: date window in BST, geography, category, travel alerts; National clusters are left out
// whenever geography is sent), applies the same defaults, keeps the list order, and records every
// call. q/q_alt aren't matched: relevance is Product A's (ADR-0002). No network, deterministic.
import { addDays, bstDate, toBstIso } from "../clock";
import type { NewsSearchItem, NewsSearchParams, NewsSearchPort, NewsSearchResult } from "./port";

export interface FakeNewsSearch extends NewsSearchPort {
  /** Every search() request in call order. */
  calls: NewsSearchParams[];
}

export function inMemoryNewsSearch(items: NewsSearchItem[] = [], now: () => Date = () => new Date()): FakeNewsSearch {
  const calls: NewsSearchParams[] = [];
  return {
    calls,
    async search(params): Promise<NewsSearchResult> {
      calls.push(params);
      const today = bstDate(now());
      const to = params.to ?? (params.from ? minDate(addDays(params.from, 29), today) : today);
      const from = params.from ?? addDays(to, -6);
      const geo = !!(params.district_id || params.upazila_id);
      const matches = items.filter((item) => {
        const day = bstDate(new Date(item.event_time));
        return (
          day >= from &&
          day <= to &&
          (!geo || item.location_precision !== "National") &&
          (!params.district_id || item.district_id === params.district_id) &&
          (!params.upazila_id || item.upazila_id === params.upazila_id) &&
          (!params.category?.length || params.category.includes(item.category)) &&
          (!params.travel_alerts_only || item.is_travel_alert)
        );
      });
      const limit = params.limit ?? 5;
      const page = matches.slice(0, limit);
      return {
        query_time: toBstIso(now()),
        response: {
          query: {
            q: params.q,
            q_alt: params.q_alt ?? null,
            lang: params.lang ?? (/[ঀ-৿]/.test(params.q) ? "bn" : "en"),
            division_id: null,
            district_id: params.district_id ?? null,
            include_mentioned_districts: params.include_mentioned_districts ?? true,
            upazila_id: params.upazila_id ?? null,
            category: params.category ?? [],
            from,
            to,
            precision: ["Exact", "Upazila", "District-wide", "National"],
            min_corroboration: null,
            travel_alerts_only: params.travel_alerts_only ?? false,
            include_claims: params.include_claims ?? false,
            sort: params.sort ?? "relevance",
            limit,
          },
          timezone: "Asia/Dhaka",
          retrieval_mode: "lexical_hybrid",
          total_count: page.length,
          items: page,
        },
      };
    },
  };
}

const minDate = (a: string, b: string) => (a < b ? a : b);
