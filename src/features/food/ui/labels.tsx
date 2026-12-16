"use client";
// Small marks on posts and replies.
import type { CommunityItemState, CommunityPost } from "../types";
import { STRINGS, type Language } from "./i18n";

const LABEL = "rounded-full border px-2 py-0.5 text-xs font-semibold";
export const NEUTRAL_LABEL = `${LABEL} border-[var(--hud-border)] text-[var(--hud-text-muted)]`;
const ACCENT_LABEL = `${LABEL} border-[var(--lens-food)]/40 text-[var(--lens-food)]`;
const WARNING_LABEL = `${LABEL} border-amber-500/40 text-amber-700 dark:text-amber-300`;

/** What an item that is not simply published says about itself. */
export function StateLabel({ state, language }: { state: CommunityItemState; language: Language }) {
  if (state === "published") return null;
  return <span className={state === "pending" ? WARNING_LABEL : NEUTRAL_LABEL}>{STRINGS[language].states[state]}</span>;
}

export function PostLabels({ post, language }: { post: CommunityPost; language: Language }) {
  const t = STRINGS[language];
  return (
    <>
      <span className={ACCENT_LABEL}>{t.types[post.type]}</span>
      {post.is_resolved && <span className={NEUTRAL_LABEL}>{t.resolved}</span>}
      <StateLabel state={post.state} language={language} />
    </>
  );
}

export function Dot({ label }: { label: string }) {
  return (
    <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-[var(--lens-food)]">
      <span className="sr-only">{label}</span>
    </span>
  );
}
