"use client";
// The form of a post or a reply, new or edited.
import { useId, useState, type FormEvent, type ReactNode } from "react";
import {
  COMMUNITY_NAME_MAX, COMMUNITY_POST_BODY_MAX, COMMUNITY_POST_TYPES, COMMUNITY_REPLY_BODY_MAX, COMMUNITY_TITLE_MAX,
} from "../contract/enums";
import type { CommunityAccess } from "./access";
import { checkDraft, type DraftField, type ItemShape, withNewId } from "./drafts";
import { type Failure, FailureText, toFailure } from "./failure";
import { FieldError, invalidProps } from "./FieldError";
import { STRINGS } from "./i18n";
import { PlaceTagPicker } from "./PlaceTagPicker";
import type { Draft } from "./storage";
import { ACTION_BAR, FIELD, LABEL, MUTED, pill, PRIMARY, SECONDARY } from "./styles";
import { keepAboveBar, useFocusInvalid } from "./useFocusInvalid";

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
  /** Adds Cancel beside the send button. */
  onCancel?: () => void;
  /** Under the fields. */
  children?: ReactNode;
}

export function ItemForm({ access, shape, isEdit = false, draft, onChange, onSend, sendLabel, onCancel, children }: ItemFormProps) {
  const { districtId, language, onUnavailable } = access;
  const t = STRINGS[language];
  const ackId = useId();
  const id = useId();
  const { form, request: focusInvalid } = useFocusInvalid();
  /** The draft that was refused here; a new draft starts unmarked. */
  const [refused, setRefused] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [isChecked, setIsChecked] = useState(false);
  const { problem, fields, hasContactDetails } = checkDraft(shape, draft, districtId);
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
    if (problem !== null) {
      setRefused(draft.clientId);
      // A reason that belongs to no field is said above the button.
      setFailure(Object.keys(fields).length === 0 ? { code: problem } : null);
      return focusInvalid();
    }
    setRefused(null);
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

  /** What is wrong with `field`, once a press was refused. It follows the text, so it goes as the text is put right. */
  function errorOf(field: DraftField) {
    const code = refused === draft.clientId ? fields[field] : undefined;
    if (code === undefined) return null;
    if (code !== "INVALID_COMMUNITY_INPUT") return t.errors[code];
    if (field === "title") return t.titleShort;
    if (field === "name") return t.nameShort;
    return isPost ? t.errors[code] : t.replyEmpty;
  }
  const errors = { title: errorOf("title"), body: errorOf("body"), name: errorOf("name") };
  const idOf = (field: DraftField) => `${id}-${field}`;

  return (
    <form ref={form} noValidate className="space-y-3" onFocus={keepAboveBar} onSubmit={send}>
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
            <div className="space-y-1">
              <label htmlFor={idOf("title")} className={LABEL}>{t.title}</label>
              <input
                id={idOf("title")} {...invalidProps(`${idOf("title")}-error`, errors.title)}
                placeholder={t.examples.title[draft.type]} maxLength={COMMUNITY_TITLE_MAX} className={FIELD}
                value={draft.title} onChange={(event) => change({ title: event.target.value })}
              />
              <FieldError id={`${idOf("title")}-error`} message={errors.title} />
            </div>
          </>
        )}
        <div className="space-y-1">
          <label htmlFor={idOf("body")} className={LABEL}>{isPost ? t.details : t.yourReply}</label>
          <textarea
            id={idOf("body")} {...invalidProps(`${idOf("body")}-error`, errors.body)}
            placeholder={isPost ? t.examples.details : t.examples.reply}
            maxLength={isPost ? COMMUNITY_POST_BODY_MAX : COMMUNITY_REPLY_BODY_MAX} rows={isPost ? 5 : 3}
            className={FIELD} value={draft.body} onChange={(event) => change({ body: event.target.value })}
          />
          <FieldError id={`${idOf("body")}-error`} message={errors.body} />
        </div>
        <div className="space-y-1">
          <label htmlFor={idOf("name")} className={LABEL}>{t.yourName}</label>
          <input
            id={idOf("name")} {...invalidProps(`${idOf("name")}-error`, errors.name)}
            placeholder={t.guest} maxLength={COMMUNITY_NAME_MAX} autoComplete="nickname"
            className={FIELD} value={draft.name} onChange={(event) => change({ name: event.target.value })}
          />
          <FieldError id={`${idOf("name")}-error`} message={errors.name} />
        </div>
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
      <div className={ACTION_BAR}>
        {/* A new item's draft is stored; an edit's is not. */}
        <FailureText
          failure={failure} language={language} note={!isEdit && failure?.code === "COMMUNITY_UNAVAILABLE" ? t.draftSaved : undefined}
        />
        <div className="flex gap-2">
          {onCancel && <button type="button" className={SECONDARY} onClick={onCancel}>{t.cancel}</button>}
          <button type="submit" disabled={isSending || isUnconfirmed} className={PRIMARY}>
            {isSending ? t.sending : failure?.code === "UPSTREAM_UNAVAILABLE" ? t.tryAgain : sendLabel}
          </button>
        </div>
      </div>
    </form>
  );
}
