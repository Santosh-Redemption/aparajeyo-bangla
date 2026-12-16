// S10: what the text of a community item may hold (contract v0.7 §2.7, ADR-F12), and the Judges that decide
// about the rest. Contact details are allowed where the contract allows them, and never reach a Judge.
import { createFilter } from "thamen-bhai";
import { createHybridFilter, type HybridFilter, type Judge } from "thamen-bhai/ai";
import { readContact } from "../contract/contact";
import type { CommunityErrorCode, CommunityPostType } from "../types";
import { fromVerdict, JUDGE_TIMEOUT_MS, type ModerationAudit, NO_FINDINGS, profanity, type ReviewAction } from "./moderation";
import { EXTRA_WORDS } from "./moderation_lexicon";

export type ItemKind = CommunityPostType | "reply";

/** The texts of one item. Null: the author left that field empty, or the kind does not have it. */
export interface ItemTexts {
  title: string | null;
  body: string | null;
  authorName: string | null;
}

const PHONE_ALLOWED_IN_BODY: Readonly<Record<ItemKind, boolean>> = {
  question: false, request: true, discussion: false, reply: true,
};

export type ContactCheck = { problem: CommunityErrorCode } | { problem: null; hasContactDetails: boolean };

/**
 * The rules about links and phone numbers. They need no database and run before the rate limit, so that a
 * mistake the author can correct costs no attempt. `acknowledged`: the author confirmed that everyone can
 * see the contact details.
 */
export function checkContact(kind: ItemKind, texts: ItemTexts, acknowledged: boolean): ContactCheck {
  const [title, body, name] = [texts.title, texts.body, texts.authorName].map((text) => readContact(text ?? ""));
  if (title!.link !== "none" || name!.link !== "none" || body!.link === "refused") {
    return { problem: "COMMUNITY_LINK_NOT_ALLOWED" };
  }
  if (title!.phone || name!.phone || (body!.phone && !PHONE_ALLOWED_IN_BODY[kind])) {
    return { problem: "COMMUNITY_PHONE_NOT_ALLOWED" };
  }
  const hasContactDetails = body!.phone || body!.link === "allowed";
  if (hasContactDetails && !acknowledged) return { problem: "CONTACT_ACK_REQUIRED" };
  return { problem: null, hasContactDetails };
}

/** Whether to publish the item, hold it for the moderator, or refuse it. Refused text is never stored. */
export interface ItemModeration {
  action: ReviewAction;
  audit: ModerationAudit;
}

export interface ItemModerator {
  moderateItem(texts: ItemTexts): Promise<ItemModeration>;
}

// Written by us, never taken from users: all of it goes into the Judge's system prompt.
const JUDGE_CONTEXT =
  "posts and replies, and their authors' names, in a district food community in Bangladesh (Aparajeyo Bangla), "
  + "where people ask for food tips and home-cooked orders";
const JUDGE_POLICY = {
  allow: [
    "asking for or offering home-made food",
    "the placeholders [phone] and [link], which replace contact details that the author may share",
  ],
  block: [
    "requests for advance payment that look like a scam",
    "selling anything that is not food",
    "sexual services, drugs or weapons",
  ],
};

/**
 * Builds the moderator of posts and replies once, at startup, with the Judges and the fail-open rule of
 * reviews. Verdicts are cached in memory only: nothing about community text is written to Valkey.
 */
export function createItemModerator({ judges }: { judges: readonly Judge[] }): ItemModerator {
  const hybrid: HybridFilter | null = judges.length === 0 ? null : createHybridFilter({
    filter: createFilter({ minSeverity: "mild", extraWords: EXTRA_WORDS }),
    judge: judges,
    context: JUDGE_CONTEXT,
    policy: JUDGE_POLICY,
    timeoutMs: JUDGE_TIMEOUT_MS,
    onJudgeError: "allow",
  });

  return {
    async moderateItem({ title, body, authorName }) {
      // The labels keep the fields apart, for the Judge and for the rules.
      const text = [["Title", title], ["Text", body], ["Author name", authorName]]
        .flatMap(([label, value]) => (value ? [`${label}: ${readContact(value).redacted}`] : []))
        .join("\n");
      const byRules = (): ItemModeration =>
        ({ action: profanity.check(text) ? "block" : "allow", audit: NO_FINDINGS });

      if (hybrid === null) return byRules();
      try {
        const { action, audit } = fromVerdict(await hybrid.check(text));
        return { action, audit };
      } catch {
        // As for reviews: check() is not expected to reject, and the rules still hold if it does.
        const { action } = byRules();
        return { action, audit: { ...NO_FINDINGS, confidence: 0, degraded: "error" } };
      }
    },
  };
}
