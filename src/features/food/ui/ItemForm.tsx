"use client";
// The form of a post or a reply, new or edited.
import { useId, useState, type FormEvent, type ReactNode } from "react";
import {
  COMMUNITY_NAME_MAX, COMMUNITY_POST_BODY_MAX, COMMUNITY_POST_TYPES, COMMUNITY_REPLY_BODY_MAX, COMMUNITY_TITLE_MAX,
} from "../contract/enums";
import type { CommunityAccess } from "./access";
import { checkDraft, type ItemShape, withNewId } from "./drafts";
import { type Failure, FailureText, toFailure } from "./failure";
import { STRINGS } from "./i18n";
import { PlaceTagPicker } from "./PlaceTagPicker";
import type { Draft } from "./storage";
import { FIELD, MUTED, pill, PRIMARY } from "./styles";

interface ItemFormProps {
  access: CommunityAccess;
  shape: ItemShape;
  /** The type of a post never changes. */
  isEdit?: boolean;
  draft: Draft;
  onChange: (draft: Draft) => void;
  /** Sends the draft. The form waits for it. */
  onSend: (draft: Draft, isAcknowledged: boolean) => Promise<void>;
  sendLabel: string;
  /** Under the fields. */
  children?: ReactNode;
}

export function ItemForm({ access, shape, isEdit = false, draft, onChange, onSend, sendLabel, children }: ItemFormProps) {
  const { districtId, language, onUnavailable } = access;
  const t = STRINGS[language];
  const ackId = useId();
  const [isSending, setIsSending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [isChecked, setIsChecked] = useState(false);
  const { problem, hasContactDetails } = checkDraft(shape, draft, districtId);
  const isPost = shape === "post";
  const isUnconfirmed = hasContactDetails && !isChecked;

  function change(fields: Partial<Draft>) {
    const next = { ...draft, ...fields };
    // The confirmation is about these contact details, so it ends with them.
    if (!checkDraft(shape, next, districtId).hasContactDetails) setIsChecked(false);
    onChange(next);
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (isSending || isUnconfirmed) return;
    if (problem !== null) return setFailure({ code: problem });
    setFailure(null);
    setIsSending(true);
    try {
      await onSend(draft, hasContactDetails);
    } catch (err) {
      const reason = toFailure(err);
      setFailure(reason);
      if (reason.code === "COMMUNITY_UNAVAILABLE") onUnavailable();
      // With this client_id the API knows only a deleted item. Another one lets the guest send the text again.
      if (reason.code === "COMMUNITY_ITEM_NOT_FOUND") onChange(withNewId(draft));
    } finally {
      setIsSending(false);
    }
  }

  return (
    <form className="space-y-3" onSubmit={send}>
      <p className={`${MUTED} rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2`}>{t.publicNotice}</p>
      <fieldset disabled={isSending} className="min-w-0 space-y-3">
        {isPost && (
          <>
            {!isEdit && (
              <div role="group" aria-label={t.postType} className="flex flex-wrap gap-1.5">
                {COMMUNITY_POST_TYPES.map((type) => (
                  <button
                    key={type} type="button" aria-pressed={draft.type === type} className={pill(draft.type === type)}
                    onClick={() => change({ type })}
                  >
                    {t.types[type]}
                  </button>
                ))}
              </div>
            )}
            <input
              aria-label={t.title} placeholder={t.title} maxLength={COMMUNITY_TITLE_MAX} className={FIELD}
              value={draft.title} onChange={(event) => change({ title: event.target.value })}
            />
          </>
        )}
        <textarea
          aria-label={isPost ? t.details : t.yourReply} placeholder={isPost ? t.details : t.yourReply}
          maxLength={isPost ? COMMUNITY_POST_BODY_MAX : COMMUNITY_REPLY_BODY_MAX} rows={isPost ? 5 : 3} className={FIELD}
          value={draft.body} onChange={(event) => change({ body: event.target.value })}
        />
        <input
          aria-label={t.yourName} placeholder={`${t.yourName}: ${t.guest}`} maxLength={COMMUNITY_NAME_MAX} autoComplete="nickname"
          className={FIELD} value={draft.name} onChange={(event) => change({ name: event.target.value })}
        />
        <PlaceTagPicker access={access} place={draft.place} onChange={(place) => change({ place })} />
        {hasContactDetails && (
          <label htmlFor={ackId} className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm text-[var(--hud-text)]">
            <input
              id={ackId} type="checkbox" checked={isChecked} onChange={(event) => setIsChecked(event.target.checked)}
              className="h-5 w-5 shrink-0 accent-[var(--map-brand)]"
            />
            {t.contactAck}
          </label>
        )}
      </fieldset>
      {children}
      <FailureText failure={failure} language={language} />
      <button type="submit" disabled={isSending || isUnconfirmed} className={PRIMARY}>
        {isSending ? t.sending : failure?.code === "UPSTREAM_UNAVAILABLE" ? t.tryAgain : sendLabel}
      </button>
    </form>
  );
}
