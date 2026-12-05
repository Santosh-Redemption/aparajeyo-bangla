// S10: server-side moderation of guest review text. Pure: no I/O, no clock.
// The API runs it on author_name and on comment before any database write, and rejects the whole
// review on a match (400 REVIEW_INAPPROPRIATE_CONTENT). Rejected text is never stored or logged.
import { createFilter } from "thamen-bhai";
import { EXTRA_WORDS, LINK_TLDS } from "./moderation_lexicon";

export type ModerationReason = "profanity" | "link" | "phone";
export type ModerationResult = { ok: true } | { ok: false; reason: ModerationReason };

// Bangla, Banglish and English profanity and slurs, with their evasions (leetspeak, split letters,
// Zalgo marks, look-alike letters, zero-width characters). Mild words (damn, crap, শালা) are allowed:
// "damn good kacchi" is an ordinary review.
const profanity = createFilter({ minSeverity: "moderate", extraWords: EXTRA_WORDS });

/** Soft hyphen, zero-width characters (ZWNJ/ZWJ included), bidi marks, word joiners, BOM. */
const INVISIBLE = /[­​-‏‪-‮⁠-⁤﻿]/g;

/** Compatibility forms (fullwidth, ligatures) become plain letters; invisible characters go. */
export function normalizeText(text: string): string {
  return text.normalize("NFKC").replace(INVISIBLE, "");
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
  if (profanity.check(normalizeText(text))) return { ok: false, reason: "profanity" };
  return { ok: true };
}
