import { TRAVEL_CATEGORIES } from "../contract/enums";
import type { TravelCategory } from "../types";
import { normalizeSearchText } from "./search_text";

/**
 * Bilingual English, Bangla, and Banglish destination terms mapped to closed `TravelCategory` values.
 * `"other"` has no synonyms because it represents uncategorized POIs.
 */
const CATEGORY_SYNONYMS: Readonly<
  Record<Exclude<TravelCategory, "other">, readonly string[]>
> = {
  beach_coast: [
    "beach",
    "sea beach",
    "coast",
    "coastal",
    "seashore",
    "sea",
    "saikot",
    "soikot",
    "সৈকত",
    "সমুদ্র সৈকত",
    "সাগর",
    "উপকূল",
  ],
  hill_nature: [
    "hill",
    "hills",
    "mountain",
    "waterfall",
    "falls",
    "jhorna",
    "jhiri",
    "valley",
    "viewpoint",
    "pahar",
    "পাহাড়",
    "পাহাড়",
    "ঝর্ণা",
    "ঝরনা",
    "উপত্যকা",
    "গিরিপথ",
  ],
  heritage_historical: [
    "fort",
    "palace",
    "heritage",
    "historical",
    "historic",
    "archaeology",
    "archaeological",
    "ruins",
    "zamindar",
    "jamidar",
    "zamindar bari",
    "jamidar bari",
    "rajbari",
    "kella",
    "কেল্লা",
    "দুর্গ",
    "প্রাসাদ",
    "জমিদার বাড়ি",
    "জমিদার বাড়ি",
    "রাজবাড়ি",
    "ঐতিহাসিক",
    "প্রত্নতাত্ত্বিক",
  ],
  forest_wildlife: [
    "forest",
    "swamp",
    "swamp forest",
    "wildlife",
    "mangrove",
    "safari",
    "jungle",
    "sanctuary",
    "bon",
    "bonanchol",
    "sundarban",
    "sundarbans",
    "বন",
    "বনাঞ্চল",
    "জঙ্গল",
    "অভয়ারণ্য",
    "সুন্দরবন",
    "ম্যানগ্রোভ",
  ],
  river_haor: [
    "river",
    "haor",
    "lake",
    "baor",
    "beel",
    "ghat",
    "waterway",
    "nodi",
    "নদী",
    "হাওর",
    "হ্রদ",
    "বাঁওড়",
    "বিল",
    "ঘাট",
  ],
  island: [
    "island",
    "islands",
    "coral island",
    "dwip",
    "char",
    "দ্বীপ",
    "চর",
    "প্রবাল দ্বীপ",
  ],
  religious_cultural: [
    "mosque",
    "masjid",
    "temple",
    "mandir",
    "pagoda",
    "shrine",
    "mazar",
    "vihara",
    "monastery",
    "church",
    "মসজিদ",
    "মন্দির",
    "বিহার",
    "প্যাগোডা",
    "মাজার",
    "দরগাহ",
    "গির্জা",
  ],
  park_resort: [
    "park",
    "resort",
    "eco park",
    "ecopark",
    "botanical garden",
    "garden",
    "uddyan",
    "পার্ক",
    "রিসোর্ট",
    "ইকো পার্ক",
    "উদ্যান",
    "বোটানিক্যাল গার্ডেন",
  ],
  museum_landmark: [
    "museum",
    "monument",
    "memorial",
    "landmark",
    "shahid minar",
    "jadughar",
    "smritishoudho",
    "জাদুঘর",
    "স্মৃতিসৌধ",
    "স্তম্ভ",
    "ভাস্কর্য",
  ],
};

const TERM_TO_CATEGORIES: ReadonlyMap<string, readonly TravelCategory[]> = (() => {
  const index = new Map<string, Set<TravelCategory>>();

  const add = (term: string, category: TravelCategory) => {
    const key = normalizeSearchText(term);
    if (key === "") return;
    let bucket = index.get(key);
    if (!bucket) {
      bucket = new Set<TravelCategory>();
      index.set(key, bucket);
    }
    bucket.add(category);
  };

  for (const category of TRAVEL_CATEGORIES) {
    if (category === "other") continue;
    add(category, category);
    add(category.replaceAll("_", " "), category);
    for (const term of CATEGORY_SYNONYMS[category]) {
      add(term, category);
    }
  }

  const frozen = new Map<string, readonly TravelCategory[]>();
  for (const [term, cats] of index.entries()) {
    frozen.set(term, [...cats].sort());
  }
  return frozen;
})();

/**
 * Returns deduplicated, deterministically sorted `TravelCategory` values matched
 * by the normalized query string (whole phrase or individual whitespace tokens).
 */
export function matchCategorySynonyms(
  normalizedQ: string,
): readonly TravelCategory[] {
  const cleaned = normalizeSearchText(normalizedQ);
  if (cleaned === "") return [];

  const matched = new Set<TravelCategory>();
  const wholeMatch = TERM_TO_CATEGORIES.get(cleaned);
  if (wholeMatch) {
    for (const cat of wholeMatch) matched.add(cat);
  }

  const tokens = cleaned.split(" ");
  if (tokens.length > 1) {
    for (const token of tokens) {
      const tokenMatch = TERM_TO_CATEGORIES.get(token);
      if (tokenMatch) {
        for (const cat of tokenMatch) matched.add(cat);
      }
    }
  }

  return [...matched].sort();
}
