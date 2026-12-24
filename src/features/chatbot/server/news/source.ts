// News Retrieval: searches the NewsSearchPort (News v2.4) and turns the clusters into numbered
// news Sources (contract §5.1) plus what the Composer may read about each one.
// Attribution (ADR-0004): every news Source names its original (non-wire) outlets and carries the
// Corroboration Index. ADR-0004: portal_url and article URLs never reach a Source or the Composer.
import type { ChatLang, Source } from "../../contract/schemas";
import { newsStoryLink } from "../grounding/deepLinks";
import type { RetrievedSource } from "../grounding/sourceBlocks";
import { placeByPcode, type GazetteerPlace } from "../gazetteer/resolve";
import type { DateRange } from "../timeRange";
import type { ArticleSource, NewsCategory, NewsSearchItem, NewsSearchParams, NewsSearchPort, NewsSearchSort } from "./port";

/** How many clusters become Sources. */
export const NEWS_SOURCE_LIMIT = 5;
/** The endpoint's q / q_alt limit (proposal §2.1). */
const QUERY_MAX_CHARS = 200;

/** The Planner's news_search parameters (CONTEXT: Plan). */
export interface NewsQuery {
  /** The search in English (ADR-0006: the Planner emits both languages). */
  query_en?: string | null;
  /** The search in Bangla script. */
  query_bn?: string | null;
  categories?: NewsCategory[];
  travel_alerts_only?: boolean;
  sort?: NewsSearchSort;
}

export async function retrieveNews(
  port: NewsSearchPort,
  query: NewsQuery,
  scope: GazetteerPlace | null,
  window: DateRange,
  firstN: number,
  lang: ChatLang,
): Promise<RetrievedSource[]> {
  // Bilingual expansion: q in the Answer Language, q_alt in the other one.
  let en = clean(query.query_en);
  let bn = clean(query.query_bn);
  // News needs a q, and words like "big news" match nothing: with no topic, search the district's
  // own name (else the country's), newest first.
  const topicless = [en, bn].every((text) => text === null || namesNoTopic(text, scope));
  if (topicless) {
    const district = scope ? placeByPcode(scope.district_pcode) : undefined;
    en = district?.name_en ?? "Bangladesh";
    bn = district?.name_bn ?? "বাংলাদেশ";
  }
  const queries = (lang === "bn" ? [["bn", bn], ["en", en]] : [["en", en], ["bn", bn]]) as [ChatLang, string | null][];
  const [first, second] = queries.filter(([, text]) => text !== null) as [ChatLang, string][];

  const [qLang, q] = first;
  const alt = second?.[1];
  const params: NewsSearchParams = { q, lang: qLang };
  if (alt && alt !== q) params.q_alt = alt;
  if (scope) {
    params.district_id = scope.district_pcode;
    if (scope.level === "adm3") params.upazila_id = scope.pcode;
    // Corridor and flood stories that only mention the district still match.
    params.include_mentioned_districts = true;
  }
  if (query.categories?.length) params.category = query.categories;
  params.from = window.from;
  params.to = window.to;
  if (query.travel_alerts_only) params.travel_alerts_only = true;
  // Compact payloads: the Composer grounds on headline + summary, not per-claim attributions.
  params.include_claims = false;
  const sort = topicless ? "recent" : query.sort;
  if (sort) params.sort = sort;
  params.limit = NEWS_SOURCE_LIMIT;

  const { response } = await port.search(params);
  return response.items
    .map((item) => ({ item, outlets: originalOutlets(item) }))
    // ADR-0004: every news Source names an outlet, so a cluster with no original one is never cited.
    .filter(({ outlets }) => outlets.length > 0)
    .slice(0, NEWS_SOURCE_LIMIT)
    .map(({ item, outlets }, i) => {
      const outlet_names_en = outlets.map((o) => o.outlet_name_en || o.outlet_name_bn);
      const outlet_names_bn = outlets.map((o) => o.outlet_name_bn || o.outlet_name_en);
      const source: Source = {
        n: firstN + i,
        type: "news",
        id: item.id,
        title_en: item.headline_en || item.headline_bn,
        title_bn: item.headline_bn || item.headline_en,
        timestamp: item.event_time,
        district_id: item.district_id,
        deep_link: newsStoryLink(item.id, item.event_time, item.district_id),
        attribution: (lang === "bn" ? outlet_names_bn : outlet_names_en).join(", "),
        corroboration_index: item.corroboration_index,
        location_precision: item.location_precision,
        outlet_names_en,
        outlet_names_bn,
      };
      return { source, content: composerContent(item, lang === "bn" ? outlet_names_bn : outlet_names_en, lang) };
    });
}

/** Words that ask for news without saying what about. */
const GENERIC_NEWS_WORDS = new Set(
  (
    "news new big latest recent today top main headline headlines event events update updates happening happenings " +
    "happened what the of in at from for this that here district area any about is are me tell show bangladesh " +
    "খবর খবরা সংবাদ নিউজ বড় সর্বশেষ নতুন আজ আজকে আজকের প্রধান ঘটনা আপডেট জেলা জেলার এলাকা এলাকার এই এখানে কী কি বাংলাদেশ বাংলাদেশের"
  )
    .normalize("NFC")
    .split(" "),
);
/** Bangla case endings a place name may carry ("টাঙ্গাইলের"). */
const PLACE_ENDINGS = ["", "র", "ের", "ে", "তে", "য়"].map((s) => s.normalize("NFC"));

/** True when every word is a generic news word or part of the scope's own name. */
function namesNoTopic(text: string, scope: GazetteerPlace | null): boolean {
  const words = (s: string) =>
    s
      .normalize("NFC")
      .toLowerCase()
      .replace(/['’]s\b/g, "")
      .split(/[^\p{L}\p{M}\p{N}]+/u)
      .filter(Boolean);
  const district = scope ? placeByPcode(scope.district_pcode) : undefined;
  const placeWords = [scope, district].flatMap((p) => (p ? words(`${p.name_en} ${p.name_bn}`) : []));
  return words(text).every(
    (word) =>
      GENERIC_NEWS_WORDS.has(word) ||
      placeWords.some((name) => word.startsWith(name) && PLACE_ENDINGS.includes(word.slice(name.length))),
  );
}

/** In the Answer Language only (the other language's text would invite mixed-language Answers). */
function composerContent(item: NewsSearchItem, outlets: string[], lang: ChatLang) {
  const bn = lang === "bn";
  const pick = (en: string | null | undefined, bnText: string | null | undefined) => (bn ? bnText || en : en || bnText) || null;
  const area =
    item.location_precision === "National"
      ? "national"
      : [
          pick(item.locality_name_en, item.locality_name_bn),
          pick(item.upazila_name_en, item.upazila_name_bn),
          pick(item.district_name_en, item.district_name_bn),
        ]
          .filter((name) => name !== null)
          .join(", ");
  return {
    headline: pick(item.headline_en, item.headline_bn),
    summary: pick(item.summary_en, item.summary_bn),
    outlets,
    corroboration_index: item.corroboration_index,
    event_time: item.event_time,
    area,
    category: item.category,
    travel_alert: item.is_travel_alert,
  };
}

/** The cluster's original outlets, once each. v2.4 already drops wire duplicates; this guards it. */
function originalOutlets(item: NewsSearchItem): ArticleSource[] {
  const seen = new Set<string>();
  return item.sources.filter((s) => !s.is_wire_duplicate && !seen.has(s.outlet_id) && seen.add(s.outlet_id));
}

const clean = (text: string | null | undefined) => text?.trim().slice(0, QUERY_MAX_CHARS) || null;
