// Words that name a cuisine in a search query (contract v0.5 §2.5). Matched against the whole
// normalized q, so dishes of several words are listed whole. Seeded from `cuisine_keywords` in
// workers/food_shared/category_map.yaml, which classifies places at import: keep the two in step.
// "other" has no synonyms: it names no cuisine. The display labels of constants.ts are listed here too:
// the API image ships api/, contract/ and types.ts only, so the API must not import constants.ts.
import { FOOD_CUISINES } from "../contract/enums";
import type { FoodCuisine } from "../types";
import { normalizeQueryText } from "./search_text";

const SYNONYMS: Readonly<Record<Exclude<FoodCuisine, "other">, readonly string[]>> = {
  bangladeshi: [
    "bangladeshi", "bengali", "deshi", "bhorta", "bhuna", "bangali khabar", "deshi khabar",
    "বাংলাদেশি", "বাঙালি", "ভর্তা", "ভুনা", "দেশি খাবার", "বাঙালি খাবার",
  ],
  biryani_kacchi: [
    "biryani", "biriyani", "biriani", "kacchi", "kachchi", "kacchi biryani", "kacchi biriyani", "tehari",
    "beef tehari", "morog polao", "chicken biryani", "mutton biryani", "beef biryani", "polao",
    "biryani & kacchi",
    "বিরিয়ানি", "বিরানি", "বিরিয়ানি ও কাচ্চি", "কাচ্চি", "কাচ্চি বিরিয়ানি", "তেহারি", "গরুর তেহারি",
    "মোরগ পোলাও", "পোলাও", "চিকেন বিরিয়ানি", "খাসির বিরিয়ানি",
  ],
  fish_seafood: [
    "fish", "seafood", "sea food", "fish & seafood", "ilish", "hilsa", "shutki", "fish fry", "ilish bhaja",
    "মাছ", "ইলিশ", "শুঁটকি", "সামুদ্রিক খাবার", "মাছ ও সামুদ্রিক খাবার", "ইলিশ ভাজা",
  ],
  kebab_grill: [
    "kebab", "kabab", "grill", "kebab & grill", "bbq", "barbecue", "shawarma", "tikka", "chap", "seekh kabab",
    "chicken tikka",
    "চাপ", "কাবাব", "গ্রিল", "কাবাব ও গ্রিল", "শর্মা", "টিক্কা", "শিক কাবাব",
  ],
  pitha: ["pitha", "pithe", "bhapa pitha", "chitoi pitha", "পিঠা", "ভাপা পিঠা", "চিতই পিঠা"],
  mishti: [
    "mishti", "misti", "sweet", "sweets", "doi", "mishti doi", "roshogolla", "rasgulla", "chomchom",
    "মিষ্টি", "দই", "মিষ্টি দই", "রসগোল্লা", "চমচম",
  ],
  chinese_thai: [
    "chinese", "thai", "chinese & thai", "asian", "noodles", "chowmein", "momo", "wonton", "thai soup",
    "চাইনিজ", "থাই", "চাইনিজ ও থাই", "নুডলস", "মোমো",
  ],
  indian: [
    "indian", "tandoori", "dosa", "north indian", "south indian", "naan",
    "ইন্ডিয়ান", "ভারতীয়", "তন্দুরি", "দোসা",
  ],
  western: [
    "western", "burger", "pizza", "pasta", "steak", "sandwich", "american", "italian", "mexican", "fries",
    "ওয়েস্টার্ন", "বার্গার", "পিজ্জা", "পাস্তা", "স্যান্ডউইচ",
  ],
};

const CUISINE_OF_WORD: ReadonlyMap<string, FoodCuisine> = (() => {
  const map = new Map<string, FoodCuisine>();
  const add = (word: string, cuisine: FoodCuisine) => map.set(normalizeQueryText(word), cuisine);
  for (const cuisine of FOOD_CUISINES) {
    if (cuisine === "other") continue;
    add(cuisine, cuisine);
    add(cuisine.replaceAll("_", " "), cuisine);
    for (const word of SYNONYMS[cuisine]) add(word, cuisine);
  }
  return map;
})();

/** The cuisine a normalized query names as a whole, or null. */
export function cuisineNamedBy(normalizedQuery: string): FoodCuisine | null {
  return CUISINE_OF_WORD.get(normalizedQuery) ?? null;
}
