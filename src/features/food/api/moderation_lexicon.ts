// Word lists for moderation.ts. Data only.
// Bangla entries are written in ordinary spelling; moderation.ts folds them (and the input) the same
// way, so spelling variants such as ী/ি, ূ/ু, ষ/স/শ, ণ/ন and চন্দ্রবিন্দু do not need separate entries.

/** A Bangla word that starts with one of these is rejected. */
export const BANGLA_ABUSIVE_PREFIXES: readonly string[] = [
  // Sexual insults and obscenities
  "খানকি", "চুদ", "চোদ", "বোকাচোদ", "মাদারচোদ", "বাইনচোদ", "বেনচোদ", "মাগি", "বেশ্যা", "রেন্ডি", "ভোদা",
  "পুটকি", "নটি", "চুতমারানি", "চুৎমারানি", "গুদমারানি",
  // Insults
  "হারামজাদ", "হারামি", "হারামখোর", "জারজ", "কুত্তি",
  // Sexual violence
  "ধর্ষ",
  // Communal and religious slurs
  "মালাউন", "নেড়েরা", "কাটমোল্লা",
];

/** A Bangla word that is exactly one of these is rejected; as a prefix they would also hit food words. */
export const BANGLA_ABUSIVE_WORDS: readonly string[] = ["বাল", "বালের", "গুদ", "ধোন", "পোদ", "নেড়ে"];

/** Word sequences that are rejected; the last word matches as a prefix (ফেলব, ফেলবো). */
export const BANGLA_ABUSIVE_PHRASES: readonly string[] = [
  "শুয়োরের বাচ্চা", "শুয়রের বাচ্চা", "কুত্তার বাচ্চা", "খানকির পোলা",
  // Threats
  "মেরে ফেলব", "খুন করে ফেলব", "খুন করব", "জবাই করে ফেলব", "পিটিয়ে মারব", "লাশ ফেলে দেব",
];

/** Food and everyday words that start like an abusive prefix: চোদ্দ is "fourteen". */
export const BANGLA_SAFE_PREFIXES: readonly string[] = ["চোদ্দ"];

/** Top-level domains that make "name.tld" in a review a link. */
export const LINK_TLDS: readonly string[] = [
  "com", "net", "org", "info", "biz", "xyz", "io", "co", "me", "bd", "ly", "gl", "link", "site", "online",
  "shop", "store", "app", "top", "click", "in", "us", "uk", "tk", "gg", "to",
];

/**
 * Food words, dishes and Bangladeshi places that contain a blacklisted term. A match inside one of
 * these words is ignored. Several are already safe today; they are listed so that a dataset update
 * cannot quietly start rejecting them.
 */
export const LATIN_SAFE_TERMS: readonly string[] = [
  "assorted", "assortment", "cumin", "cummin", "cumilla", "comilla", "shiitake", "shitake", "cocktail",
  "classy", "spicy", "breast", "basmati", "shingara", "singara", "maggi", "magur", "scunthorpe", "peacock",
  "hancock", "dickens", "grape", "bass", "chutney", "dhonepata",
];

/**
 * Romanized Bangla (Banglish) and English threats, as obscenity patterns: `|` marks a word boundary.
 * obscenity collapses repeated letters before matching (kuttar -> kutar, baccha -> bacha; only
 * b e o l s g may stay doubled), so every pattern is written in that collapsed form.
 */
export const LATIN_ABUSIVE_PATTERNS: readonly string[] = [
  // Sexual insults and obscenities
  "|khanki", "|magi|", "|magir|", "|chudi", "|chudmarani|", "|chutmarani|", "|chod|", "|choda", "|chodon",
  "|chodna", "|chodbo", "|chodse", "|bokachod", "|madarchod", "|maderchod", "|motherchod", "|bainchod",
  "|baincod", "|benchod", "|bhenchod", "|behenchod", "|besha|", "|bessha|", "|beshya|", "|voda|", "|bhoda|",
  "|putki|", "|gandu|",
  // Insults
  "|haramjada", "|haramzada", "|harami|", "|haramkhor", "|kutar bacha", "|shuorer bacha", "|suorer bacha",
  "|shuyorer bacha", "|shuorer baca", "|jaroj|",
  // Sexual violence
  "|dhorshon", "|dhorshan",
  // Communal slurs
  "|malaun", "|malaon",
  // Threats
  "|mere felbo", "|mere fel bo", "|khun kore felbo", "|khun korbo", "|jobai kore felbo", "|kill yourself",
  "|kill your self", "|kill you|", "|kys|", "|gona kill",
];
