// Word lists for moderation.ts. Data only.
// Profanity and slurs come from thamen-bhai. This file keeps only what it does not cover:
// threats and sexual violence (out of thamen-bhai's scope), plus the top-level domains of the link check.
import type { Entry, FilterOptions } from "thamen-bhai";

const threat = (root: string, variants: string[] = []): Entry => ({
  root, variants, severity: "severe", category: "insult",
});
const sexualViolence = (root: string, variants: string[] = []): Entry => ({
  root, variants, severity: "severe", category: "sexual",
});

/**
 * Extra entries for thamen-bhai's createFilter. A root that contains a space is a phrase.
 * Bangla folding treats ো and ও as distinct, so the ফেলবো / করবো spellings are listed as variants.
 */
export const EXTRA_WORDS: NonNullable<FilterOptions["extraWords"]> = {
  bn: [
    // Threats
    threat("মেরে ফেলব", ["মেরে ফেলবো"]),
    threat("খুন করে ফেলব", ["খুন করে ফেলবো"]),
    threat("খুন করব", ["খুন করবো"]),
    threat("জবাই করে ফেলব", ["জবাই করে ফেলবো"]),
    threat("পিটিয়ে মারব", ["পিটিয়ে মারবো"]),
    threat("লাশ ফেলে দেব", ["লাশ ফেলে দেবো"]),
    // Sexual violence
    sexualViolence("ধর্ষণ", ["ধর্ষক", "ধর্ষিতা", "ধর্ষিত"]),
  ],
  banglish: [
    // Threats
    threat("mere felbo", ["mere fel bo"]),
    threat("khun kore felbo"),
    threat("khun korbo"),
    threat("jobai kore felbo"),
    // Sexual violence
    sexualViolence("dhorshon", ["dhorshan", "dhorshok"]),
  ],
  en: [
    // Threats
    threat("kill yourself", ["kill your self", "kill you", "kys", "gonna kill", "gona kill"]),
  ],
};

/** Top-level domains that make "name.tld" in a review a link. */
export const LINK_TLDS: readonly string[] = [
  "com", "net", "org", "info", "biz", "xyz", "io", "co", "me", "bd", "ly", "gl", "link", "site", "online",
  "shop", "store", "app", "top", "click", "in", "us", "uk", "tk", "gg", "to",
];
