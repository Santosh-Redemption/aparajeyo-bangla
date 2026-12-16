"use client";
// Changes an own post or reply. This draft is not stored: editing ends after 15 minutes anyway.
import { useState } from "react";
import type { CommunityPost, CommunityReply } from "../types";
import type { CommunityAccess } from "./access";
import { newDraft } from "./drafts";
import { STRINGS } from "./i18n";
import { ItemForm } from "./ItemForm";
import type { Draft } from "./storage";
import { CARD, SECONDARY } from "./styles";

interface EditFormProps {
  access: CommunityAccess;
  item: CommunityPost | CommunityReply;
  onSave: (draft: Draft, isAcknowledged: boolean) => Promise<void>;
  /** After it was saved, or given up. */
  onClose: () => void;
}

export function EditForm({ access, item, onSave, onClose }: EditFormProps) {
  const t = STRINGS[access.language];
  const isPost = "title" in item;
  const [draft, setDraft] = useState(() =>
    newDraft({
      ...(isPost ? { type: item.type, title: item.title ?? "" } : {}), body: item.body ?? "", name: item.author_name ?? "", place: item.place,
    }));

  async function save(sent: Draft, isAcknowledged: boolean) {
    await onSave(sent, isAcknowledged);
    onClose();
  }

  return (
    <article className={`${CARD} p-4`}>
      <ItemForm
        access={access} shape={isPost ? "post" : "reply"} isEdit draft={draft} onChange={setDraft} onSend={save} sendLabel={t.save}
      >
        <button type="button" className={`${SECONDARY} w-full`} onClick={onClose}>{t.cancel}</button>
      </ItemForm>
    </article>
  );
}
