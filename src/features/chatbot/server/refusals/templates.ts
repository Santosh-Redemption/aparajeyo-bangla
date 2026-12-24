// Templated Refusals (ADR-0004): fixed bilingual text, produced without an LLM call.
import type { ChatLang, Source } from "../../contract/schemas";
import { mapViewLink } from "../grounding/deepLinks";
import type { UnsupportedDomain } from "../llm/port";

/** Domains the assistant has no Retrieval for, though the Map already shows them. */
const MAP_ONLY: Record<UnsupportedDomain, Record<ChatLang, string>> = {
  weather: {
    bn: "আবহাওয়ার প্রশ্নের উত্তর এখনো দিতে পারি না, তবে মানচিত্রে দেখতে পারেন।",
    en: "I can't answer weather questions yet, but the map can. Open the weather map to check the 24-hour forecast.",
  },
  travel: {
    bn: "ভ্রমণের প্রশ্নের উত্তর এখনো দিতে পারি না, তবে মানচিত্রে দেখতে পারেন।",
    en: "I can't answer travel questions yet, but the map can. Open the travel map to browse places.",
  },
};

export function mapOnlyText(domain: UnsupportedDomain, lang: ChatLang): string {
  return MAP_ONLY[domain][lang];
}

const MAP_VIEW_TITLE: Record<UnsupportedDomain, { en: string; bn: string }> = {
  weather: { en: "Open the weather map", bn: "আবহাওয়ার মানচিত্র খুলুন" },
  travel: { en: "Open the travel map", bn: "ভ্রমণের মানচিত্র খুলুন" },
};

/**
 * The map link sent with that Refusal. It travels as a help Source, the one Source type that needs
 * no upstream item, so the contract's schema is unchanged.
 */
export function mapViewSource(domain: UnsupportedDomain, districtPcode: string | null): Source {
  return {
    n: 1,
    type: "help",
    id: "about_assistant",
    title_en: MAP_VIEW_TITLE[domain].en,
    title_bn: MAP_VIEW_TITLE[domain].bn,
    timestamp: null,
    district_id: null,
    deep_link: mapViewLink(domain, districtPcode),
    attribution: "Aparajeyo",
  };
}

const OUT_OF_SCOPE: Record<ChatLang, string> = {
  bn: "আমি শুধু বাংলাদেশের খাবার, খবর, সরকারি সতর্কতা আর এই মানচিত্র নিয়ে সাহায্য করতে পারি।",
  en: "I can only help with food, news, official alerts and this Map, inside Bangladesh.",
};

export function outOfScopeText(lang: ChatLang): string {
  return OUT_OF_SCOPE[lang];
}

const NO_RESULTS: Record<ChatLang, string> = {
  bn: "মানচিত্রের তথ্যে এর কিছু খুঁজে পাইনি। অন্য জায়গা বা আরও সাধারণ কিছু লিখে দেখুন।",
  en: "I couldn't find anything for that in the Map's data. Try another place or a broader search.",
};

export function noResultsText(lang: ChatLang): string {
  return NO_RESULTS[lang];
}

/** Food: nothing in the searched area has a brand menu or a guest-reported price (null: nowhere). */
export function noMenuText(place: { name_en: string; name_bn: string } | null, lang: ChatLang): string {
  if (lang === "bn") return `${place ? `${place.name_bn} এলাকার ` : ""}কোনো মেনু বা জানানো দাম এখনো ম্যাপে নেই।`;
  return place ? `No menus or reported prices for ${place.name_en} yet.` : "No menus or reported prices on the map yet.";
}

const NO_VALID_CITATIONS: Record<ChatLang, string> = {
  bn: "এর কোনো সূত্রসহ উত্তর খুঁজে পাইনি। একটি জায়গা বা তারিখের নাম লিখে দেখুন।",
  en: "I couldn't find a sourced answer to that. Try naming a place or a date.",
};

export function noValidCitationsText(lang: ChatLang): string {
  return NO_VALID_CITATIONS[lang];
}

const bnDigits = (s: string) => s.replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);

/** Food: the Question asks about a time after the Food dataset_version (YYYY-MM-DD), which the text shows. */
export function staleFoodText(datasetVersion: string, lang: ChatLang): string {
  return lang === "bn"
    ? `মানচিত্রের খাবারের তথ্য সর্বশেষ হালনাগাদ হয়েছে ${bnDigits(datasetVersion)} তারিখে, তাই এর পরের কিছু জানাতে পারছি না। এখন মানচিত্রে থাকা জায়গাগুলো নিয়ে জিজ্ঞেস করুন।`
    : `The Map's food data was last updated on ${datasetVersion}, so I can't tell you about anything newer. Ask about the places on the Map now.`;
}

/** News: the Question asks about days after today (YYYY-MM-DD, BST), which the text shows. */
export function staleNewsText(today: string, lang: ChatLang): string {
  return lang === "bn"
    ? `মানচিত্রের খবর আজ, ${bnDigits(today)} পর্যন্ত, তাই এর পরের দিনগুলোর কথা বলতে পারছি না। গত ৩০ দিনের খবর নিয়ে জিজ্ঞেস করুন।`
    : `The Map's news goes up to today, ${today}, so I can't tell you about later dates. Ask about the past 30 days.`;
}

/** Appended to a news Answer whose requested range was cut to the 30 days News can search at once. */
export function newsRangeClampedNotice(from: string, to: string, lang: ChatLang): string {
  return lang === "bn"
    ? `\n\n(খবর একবারে ৩০ দিনের খোঁজা যায়, তাই শুধু ${bnDigits(from)} থেকে ${bnDigits(to)} পর্যন্ত দেখেছি।)`
    : `\n\n(News is searched 30 days at a time, so I looked at ${from} to ${to} only.)`;
}

const UNAVAILABLE: Record<"food" | "news" | "alerts", Record<ChatLang, string>> = {
  food: { bn: "খাবারের জায়গা এখন খোঁজা যায়নি।", en: "Food places couldn't be searched right now." },
  news: { bn: "খবর এখন খোঁজা যায়নি।", en: "News couldn't be searched right now." },
  alerts: { bn: "সরকারি সতর্কতা এখন দেখা যায়নি।", en: "Official alerts couldn't be checked right now." },
};

/** Appended when a domain's upstream failed and the turn went on without it (ticket 0014). */
export function unavailableNotice(domains: readonly ("food" | "news" | "alerts")[], lang: ChatLang): string {
  if (domains.length === 0) return "";
  return `\n\n(${domains.map((d) => UNAVAILABLE[d][lang]).join(" ")})`;
}

/** Appended to a templated reply so the Pinned Alerts in `sources` are still named and cited (ADR-0004). */
export function pinnedAlertsNotice(alerts: Pick<Source, "n" | "title_en" | "title_bn">[], lang: ChatLang): string {
  if (alerts.length === 0) return "";
  const items = alerts.map((a) => `${lang === "bn" ? a.title_bn : a.title_en} [${a.n}]`);
  return lang === "bn"
    ? `\n\nএই এলাকার সরকারি সতর্কতা: ${items.join("; ")}।`
    : `\n\nOfficial alerts for this area: ${items.join("; ")}.`;
}
