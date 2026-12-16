"use client";
// The form for a new post.
import { COMMUNITY_POST_BODY_MAX, COMMUNITY_POST_TYPES, COMMUNITY_TITLE_MAX } from "../contract/enums";
import type { CommunityPostType } from "../types";
import { STRINGS, type Language } from "./i18n";
import { FIELD, pill } from "./styles";
import { ViewHeader } from "./ViewHeader";

export interface PostDraft {
  type: CommunityPostType;
  title: string;
  body: string;
}

export const EMPTY_DRAFT: PostDraft = { type: "question", title: "", body: "" };

interface ComposerProps {
  draft: PostDraft;
  onChange: (draft: PostDraft) => void;
  onBack: () => void;
  language: Language;
}

export function Composer({ draft, onChange, onBack, language }: ComposerProps) {
  const t = STRINGS[language];
  return (
    <form className="space-y-3" onSubmit={(event) => event.preventDefault()}>
      <ViewHeader title={t.newPost} onBack={onBack} language={language} />
      <div role="group" aria-label={t.postType} className="flex flex-wrap gap-1.5">
        {COMMUNITY_POST_TYPES.map((type) => (
          <button
            key={type} type="button" aria-pressed={draft.type === type} className={pill(draft.type === type)}
            onClick={() => onChange({ ...draft, type })}
          >
            {t.types[type]}
          </button>
        ))}
      </div>
      <input
        aria-label={t.title} placeholder={t.title} maxLength={COMMUNITY_TITLE_MAX} className={FIELD}
        value={draft.title} onChange={(event) => onChange({ ...draft, title: event.target.value })}
      />
      <textarea
        aria-label={t.details} placeholder={t.details} maxLength={COMMUNITY_POST_BODY_MAX} rows={5} className={FIELD}
        value={draft.body} onChange={(event) => onChange({ ...draft, body: event.target.value })}
      />
    </form>
  );
}
