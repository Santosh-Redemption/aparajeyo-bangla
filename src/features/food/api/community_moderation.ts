// S10: what the text of a community item may hold (contract v0.7 §2.7, ADR-F12). Pure. C-03 refuses every
// link and phone number, with the rules of reviews; C-04 allows them where the contract does, and adds the
// Judges.
import type { CommunityErrorCode } from "../types";
import { moderate, type ModerationAudit, type ReviewAction } from "./moderation";

/** The texts of one item. Null: the author left that field empty. */
export type ItemTexts = readonly (string | null)[];

const reasonsIn = (texts: ItemTexts) =>
  texts.flatMap((text) => {
    const result = text === null ? null : moderate(text);
    return result === null || result.ok ? [] : [result.reason];
  });

/**
 * The rules about links and phone numbers. They need no database and run before the rate limit, so that a
 * mistake the author can correct costs no attempt. Null: the texts follow them.
 */
export function contactProblem(texts: ItemTexts): CommunityErrorCode | null {
  const reasons = reasonsIn(texts);
  if (reasons.includes("link")) return "COMMUNITY_LINK_NOT_ALLOWED";
  if (reasons.includes("phone")) return "COMMUNITY_PHONE_NOT_ALLOWED";
  return null;
}

const RULES: ModerationAudit = {
  source: "rules", category: null, confidence: null, reason: null, judge: null, degraded: null,
};

/** Whether to publish the item, hold it for the moderator, or refuse it. Refused text is never stored. */
export function moderateItem(texts: ItemTexts): { action: ReviewAction; audit: ModerationAudit } {
  return { action: reasonsIn(texts).length > 0 ? "block" : "allow", audit: RULES };
}
