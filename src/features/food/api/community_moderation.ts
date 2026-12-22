// The Judges that decide about the text of a community item, after the contact rules of contract/contact.ts.
// Contact details are allowed where the contract allows them, and never reach a Judge (contract v0.7 §2.7, ADR-F12).
import { createFilter } from "thamen-bhai";
import { createHybridFilter, type HybridFilter, type Judge } from "thamen-bhai/ai";
import { checkContact, type ItemKind, type ItemTexts, readContact } from "../contract/contact";
import { fromVerdict, JUDGE_TIMEOUT_MS, type ModerationAudit, NO_FINDINGS, profanity, type ReviewAction } from "./moderation";
import { EXTRA_WORDS } from "./moderation_lexicon";

export { checkContact, type ItemKind, type ItemTexts };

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

interface TextModeratorOptions {
  judges: readonly Judge[];
  /** Both are ours, never user text: they go into the Judge's system prompt. */
  context: string;
  policy: { allow: string[]; block: string[] };
}

/**
 * Decides about one text of the community, with the Judges and the fail-open rule of reviews. Verdicts are
 * cached in memory only: nothing about community text is written to Valkey.
 */
export function createTextModerator({ judges, context, policy }: TextModeratorOptions) {
  const hybrid: HybridFilter | null = judges.length === 0 ? null : createHybridFilter({
    filter: createFilter({ minSeverity: "mild", extraWords: EXTRA_WORDS }),
    judge: judges,
    context,
    policy,
    timeoutMs: JUDGE_TIMEOUT_MS,
    onJudgeError: "allow",
  });

  return async (text: string): Promise<ItemModeration> => {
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
  };
}

/** Builds the moderator of posts and replies once, at startup. */
export function createItemModerator({ judges }: { judges: readonly Judge[] }): ItemModerator {
  const moderate = createTextModerator({ judges, context: JUDGE_CONTEXT, policy: JUDGE_POLICY });
  return {
    moderateItem: ({ title, body, authorName }) =>
      // The labels keep the fields apart, for the Judge and for the rules.
      moderate([["Title", title], ["Text", body], ["Author name", authorName]]
        .flatMap(([label, value]) => (value ? [`${label}: ${readContact(value).redacted}`] : []))
        .join("\n")),
  };
}
