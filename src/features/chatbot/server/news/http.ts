// NewsSearchPort over HTTP: News v2.4 GET /api/v1/news/search, revised (Docs repo:
// contracts/rag_chatbot/news_v2.4_search_proposal.md §2). When Product A ran the search comes from
// the X-Query-Time header, not the body (§2.3, so the body's ETag stays stable).
// Failures become UpstreamError("news").
import { commaList, getJson, UpstreamError, type UpstreamOptions } from "../upstream/http";
import type { NewsSearchPort, NewsSearchResponse } from "./port";

const flag = (value: boolean | undefined) => (value === undefined ? undefined : String(value));

export function newsHttp(options: UpstreamOptions): NewsSearchPort {
  return {
    async search(params) {
      const { body, headers } = await getJson("news", options, "api/v1/news/search", {
        q: params.q,
        q_alt: params.q_alt,
        lang: params.lang,
        district_id: params.district_id,
        include_mentioned_districts: flag(params.include_mentioned_districts),
        upazila_id: params.upazila_id,
        category: commaList(params.category),
        from: params.from,
        to: params.to,
        travel_alerts_only: flag(params.travel_alerts_only),
        include_claims: flag(params.include_claims),
        sort: params.sort,
        limit: params.limit === undefined ? undefined : String(params.limit),
      });
      return { response: checked(body), query_time: headers.get("x-query-time") };
    },
  };
}

function checked(body: unknown): NewsSearchResponse {
  const r = body as Partial<NewsSearchResponse> | null;
  if (!r || !Array.isArray(r.items) || !r.items.every((i) => Array.isArray(i?.sources))) {
    throw new UpstreamError("news", "response off contract");
  }
  return r as NewsSearchResponse;
}
