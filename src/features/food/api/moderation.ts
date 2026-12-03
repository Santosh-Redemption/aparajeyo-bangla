// S10: server-side moderation of guest review text. Pure: no I/O, no clock.
// The API runs it on author_name and on comment before any database write, and rejects the whole
// review on a match (400 REVIEW_INAPPROPRIATE_CONTENT). Rejected text is never stored or logged.
import {
  DataSet, englishDataset, englishRecommendedTransformers, parseRawPattern, RegExpMatcher,
} from "obscenity";
import {
  BANGLA_ABUSIVE_PHRASES, BANGLA_ABUSIVE_PREFIXES, BANGLA_ABUSIVE_WORDS, BANGLA_SAFE_PREFIXES,
  LATIN_ABUSIVE_PATTERNS, LATIN_SAFE_TERMS, LINK_TLDS,
} from "./moderation_lexicon";

export type ModerationReason = "profanity" | "link" | "phone";
export type ModerationResult = { ok: true } | { ok: false; reason: ModerationReason };

const dataset = new DataSet<{ originalWord: string }>().addAll(englishDataset);
for (const raw of LATIN_ABUSIVE_PATTERNS) {
  dataset.addPhrase((phrase) => phrase.setMetadata({ originalWord: raw }).addPattern(parseRawPattern(raw)));
}
dataset.addPhrase((phrase) =>
  LATIN_SAFE_TERMS.reduce((p, term) => p.addWhitelistedTerm(term), phrase.setMetadata({ originalWord: "safe" })));

const matcher = new RegExpMatcher({ ...dataset.build(), ...englishRecommendedTransformers });

/** Soft hyphen, zero-width characters (ZWNJ/ZWJ included), bidi marks, word joiners, BOM. */
const INVISIBLE = /[­​-‏‪-‮⁠-⁤﻿]/g;

/** Compatibility forms (fullwidth, ligatures) become plain letters; invisible characters go. */
export function normalizeText(text: string): string {
  return text.normalize("NFKC").replace(INVISIBLE, "");
}

// One written character (a letter with its vowel signs), a digit, or a symbol leetspeak uses for a letter.
const GLYPH = String.raw`(?:\p{L}\p{M}*|[\p{N}@$!|])`;
const GLYPH_EDGE = String.raw`[\p{L}\p{M}\p{N}@$!|]`;
/** Punctuation put between the letters of a word: f.u.c.k, f-u-c-k, f*u*c*k, খা.ন.কি. */
const INNER_SEPARATORS = new RegExp(String.raw`(?<=${GLYPH_EDGE})[.\-_*~+'\x60"^]+(?=${GLYPH_EDGE})`, "gu");
/** Three or more single characters separated by spaces: f u c k, খা ন কি. */
const SPACED_LETTERS = new RegExp(
  String.raw`(?<!${GLYPH_EDGE})(?:${GLYPH}[\s.\-_*~]+){2,}${GLYPH}(?!${GLYPH_EDGE})`,
  "gu",
);

/** The readings of `text` that obfuscation tries to hide, the plain one first. */
function readings(text: string): string[] {
  const plain = normalizeText(text);
  const joined = plain.replace(INNER_SEPARATORS, "");
  const spaced = joined.replace(SPACED_LETTERS, (run) => run.replace(/[\s.\-_*~]+/g, ""));
  return [...new Set([plain, joined, spaced])];
}

// Bangla. Folding maps spelling variants onto one form, in the lexicon and in the input alike.
const BANGLA_FOLDS: readonly [RegExp, string][] = [
  [/ী/g, "ি"], [/ূ/g, "ু"], [/ঈ/g, "ই"], [/ঊ/g, "উ"], [/ণ/g, "ন"], [/[ষস]/g, "শ"], [/ৎ/g, "ত"],
  [/[ঁ়]/g, ""], // চন্দ্রবিন্দু and nukta (NFKC splits য় ড় ঢ় into letter + nukta)
  [/(.)\1+/gu, "$1"], // খাাাানকি
];

function foldBangla(word: string): string {
  return BANGLA_FOLDS.reduce((w, [from, to]) => w.replace(from, to), normalizeText(word));
}

const banglaWords = (text: string) => text.split(/[^ঀ-৿]+/u).filter(Boolean).map(foldBangla);

const ABUSIVE_PREFIXES = BANGLA_ABUSIVE_PREFIXES.map(foldBangla);
const ABUSIVE_WORDS = new Set(BANGLA_ABUSIVE_WORDS.map(foldBangla));
const SAFE_PREFIXES = BANGLA_SAFE_PREFIXES.map(foldBangla);
const ABUSIVE_PHRASES = BANGLA_ABUSIVE_PHRASES.map((phrase) => ` ${banglaWords(phrase).join(" ")}`);

function hasBanglaAbuse(text: string): boolean {
  const words = banglaWords(text);
  const abusiveWord = words.some((word) =>
    ABUSIVE_WORDS.has(word) ||
    (ABUSIVE_PREFIXES.some((p) => word.startsWith(p)) && !SAFE_PREFIXES.some((p) => word.startsWith(p))));
  const line = ` ${words.join(" ")}`;
  return abusiveWord || ABUSIVE_PHRASES.some((phrase) => line.includes(phrase));
}

// Spam: links and phone numbers (reviews are not ads).
const URL_START = /(?:https?:\/\/|www\.)\S/iu;
const DOMAIN = new RegExp(
  String.raw`[\p{L}\p{N}-]\.(?:${LINK_TLDS.join("|")})(?![\p{L}\p{N}])`,
  "iu",
);
/** Digits with the separators people put inside phone numbers. */
const DIGIT_RUN = /\+?\d(?:[\s\-.()]*\d)+/g;
const BD_MOBILE = /(?:88)?01[3-9]\d{8}/;
/** Longer than any price, date or time a review would write in one run. */
const MAX_PLAIN_DIGITS = 11;

const asciiDigits = (text: string) => text.replace(/[০-৯]/gu, (d) => String(d.charCodeAt(0) - 0x09e6));

function spamReason(text: string): ModerationReason | null {
  if (URL_START.test(text) || DOMAIN.test(text)) return "link";
  for (const [run] of asciiDigits(text).matchAll(DIGIT_RUN)) {
    const digits = run.replace(/\D/g, "");
    if (BD_MOBILE.test(digits) || digits.length > MAX_PLAIN_DIGITS) return "phone";
  }
  return null;
}

export function moderate(text: string): ModerationResult {
  const spam = spamReason(normalizeText(text));
  if (spam !== null) return { ok: false, reason: spam };
  for (const reading of readings(text)) {
    if (matcher.hasMatch(reading) || hasBanglaAbuse(reading)) return { ok: false, reason: "profanity" };
  }
  return { ok: true };
}
