// S10: server-side moderation of guest review text (author_name and comment), before any database write.
// Layer 1 is deterministic: link and phone spam, then thamen-bhai's profanity rules. Layer 2 is optional:
// a Judge (an LLM) decides on text that Layer 1 only flags as mild or does not flag at all. The API
// rejects a blocked review (400 REVIEW_INAPPROPRIATE_CONTENT); rejected text is never stored or logged.
import { createFilter } from "thamen-bhai";
import {
  type CachedJudgement, createHybridFilter, type Degraded, gemini, groq, type HybridFilter, type Judge, type Verdict, type VerdictCache,
} from "thamen-bhai/ai";
import type { Config } from "./config";
import { EXTRA_WORDS, LINK_TLDS } from "./moderation_lexicon";

export type ModerationReason = "profanity" | "link" | "phone";
export type ModerationResult = { ok: true } | { ok: false; reason: ModerationReason };

// Bangla, Banglish, Hinglish and English profanity and slurs, with their evasions (leetspeak, split
// letters, Zalgo marks, look-alike letters, zero-width characters). Without a Judge, mild words
// (damn, crap, শালা) are allowed: "damn good kacchi" is an ordinary review.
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

/** What to do with a review: publish it, hold it for a moderator (status 'pending'), or reject it. */
export type ReviewAction = "allow" | "review" | "block";

/** Stored with the review (ugc.place_reviews.moderation_*). Never sent to clients. */
export interface ModerationAudit {
  /** `rules`: Layer 1 decided, alone or because no Judge answered. `ai`: a Judge decided. */
  source: "rules" | "ai";
  category: string | null;
  confidence: number | null;
  reason: string | null;
  /** The Judge that answered, such as `groq:openai/gpt-oss-20b`. */
  judge: string | null;
  /** Why a Judge should have decided but did not. The review was then allowed (fail-open). */
  degraded: Degraded | null;
}

export interface ReviewModeration {
  action: ReviewAction;
  /** Set only when action is `block`. */
  blockReason?: ModerationReason;
  audit: ModerationAudit;
}

export interface ReviewText {
  /** As the guest sent it: null or blank when they gave no name. */
  authorName: string | null;
  /** Null or blank for a rating-only review. */
  comment: string | null;
}

export interface ReviewModerator {
  moderateReview(review: ReviewText): Promise<ReviewModeration>;
}

export interface ReviewModeratorOptions {
  /** Tried in order within `timeoutMs`. Empty: Layer 1 decides alone, as before Layer 2 existed. */
  judges: readonly Judge[];
  /** Where Judge answers are kept. Default: thamen-bhai's in-memory cache (500 entries, 24 h). */
  cache?: VerdictCache | false;
  /** Time budget for all Judge calls of one review. Default 2500 ms. */
  timeoutMs?: number;
}

/** Written by us, never taken from users: it goes into the Judge's system prompt. */
const JUDGE_CONTEXT =
  "restaurant reviews and reviewer display names on a Bangladeshi food discovery platform (Aparajeyo Bangla)";
const JUDGE_TIMEOUT_MS = 2500;

const NO_FINDINGS: ModerationAudit = {
  source: "rules", category: null, confidence: null, reason: null, judge: null, degraded: null,
};

const blocked = (blockReason: ModerationReason, audit: ModerationAudit): ReviewModeration =>
  ({ action: "block", blockReason, audit });

const RULE_BLOCK: ModerationAudit = { ...NO_FINDINGS, confidence: 1, reason: "Layer 1 match" };

function fromVerdict(verdict: Verdict): ReviewModeration {
  const audit: ModerationAudit = {
    source: verdict.source,
    category: verdict.category ?? null,
    confidence: verdict.confidence,
    reason: verdict.reason || null,
    judge: verdict.judge ?? null,
    degraded: verdict.degraded ?? null,
  };
  // Whatever the Judge's category, the guest only learns that the text was inappropriate.
  return verdict.action === "block" ? blocked("profanity", audit) : { action: verdict.action, audit };
}

/** The one text a Judge reads for a review. The labels keep the two fields apart for Layer 1 too. */
function judgedText(authorName: string | null, comment: string | null): string {
  if (authorName !== null && comment !== null) return `Reviewer name: ${authorName}\nReview: ${comment}`;
  return (authorName ?? comment)!;
}

/** A string store with expiry, such as ValkeyCache. Misses and failures both yield undefined. */
export interface TextStore {
  getText(key: string): Promise<string | undefined>;
  setText(key: string, value: string, ttlSeconds: number): Promise<void>;
}

const VERDICT_KEY_PREFIX = "food:mod:v1:";
const VERDICT_TTL_MAX_SECONDS = 86_400;

/**
 * Judge answers shared by every API instance, so one text costs one Judge call a day. Fail-open: a
 * store that cannot be read or written only costs another Judge call.
 */
export function createVerdictCache(store: TextStore): VerdictCache {
  return {
    async get(key) {
      try {
        const raw = await store.getText(VERDICT_KEY_PREFIX + key);
        if (raw === undefined) return undefined;
        const value: unknown = JSON.parse(raw);
        // thamen-bhai validates the result again before using it; this only rejects other shapes.
        if (typeof value !== "object" || value === null) return undefined;
        const { result, judge } = value as Record<string, unknown>;
        if (typeof judge !== "string" || typeof result !== "object" || result === null) return undefined;
        return value as CachedJudgement;
      } catch {
        return undefined;
      }
    },
    async set(key, value, ttlMs) {
      const ttlSeconds = Math.max(1, Math.min(VERDICT_TTL_MAX_SECONDS, Math.ceil(ttlMs / 1000)));
      try {
        await store.setText(VERDICT_KEY_PREFIX + key, JSON.stringify(value), ttlSeconds);
      } catch {
        // Fail-open: the next identical text asks the Judge again.
      }
    },
  };
}

/** The Judge chain, in fallback order: Gemini, then Groq. Empty when AI moderation is off. */
export function judgesFromConfig(config: Config["moderation"]): Judge[] {
  if (!config.aiEnabled) return [];
  const judges: Judge[] = [];
  if (config.geminiApiKey !== null) {
    judges.push(gemini({ apiKey: config.geminiApiKey, model: "gemini-3.5-flash-lite" }));
  }
  if (config.groqApiKey !== null) {
    judges.push(groq({
      apiKey: config.groqApiKey,
      model: "openai/gpt-oss-20b",
      extraBody: { reasoning_effort: "low" },
    }));
  }
  return judges;
}

/**
 * Builds the review moderator once, at startup. With Judges, Layer 1 blocks moderate and severe
 * Matches at once and hands mild ones to the Judge as hints; when no Judge answers, the review is
 * allowed and the audit records why (fail-open: a provider outage never blocks a diner).
 */
export function createReviewModerator(options: ReviewModeratorOptions): ReviewModerator {
  const hybrid: HybridFilter | null = options.judges.length === 0 ? null : createHybridFilter({
    filter: createFilter({ minSeverity: "mild", extraWords: EXTRA_WORDS }),
    judge: options.judges,
    context: JUDGE_CONTEXT,
    timeoutMs: options.timeoutMs ?? JUDGE_TIMEOUT_MS,
    onJudgeError: "allow",
    ...(options.cache === undefined ? {} : { cache: options.cache }),
  });

  return {
    async moderateReview(review) {
      const fields = [review.authorName, review.comment]
        .map((text) => (text === null || text.trim() === "" ? null : text));
      const present = fields.filter((text): text is string => text !== null);
      if (present.length === 0) return { action: "allow", audit: NO_FINDINGS };

      // Spam first, on each field: sync, and never worth a Judge call.
      for (const text of present) {
        const spam = spamReason(normalizeText(text));
        if (spam !== null) return blocked(spam, RULE_BLOCK);
      }

      if (hybrid === null) {
        const dirty = present.some((text) => profanity.check(normalizeText(text)));
        return dirty ? blocked("profanity", RULE_BLOCK) : { action: "allow", audit: NO_FINDINGS };
      }

      const [authorName = null, comment = null] = fields;
      const text = normalizeText(judgedText(authorName, comment));
      try {
        return fromVerdict(await hybrid.check(text));
      } catch {
        // check() rejects only on an abort signal, which is never passed; still, Layer 1 holds.
        if (profanity.check(text)) return blocked("profanity", RULE_BLOCK);
        return { action: "allow", audit: { ...NO_FINDINGS, confidence: 0, degraded: "error" } };
      }
    },
  };
}
