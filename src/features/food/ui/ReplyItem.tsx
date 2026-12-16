"use client";
// A reply in an open thread.
import { useState } from "react";
import type { CommunityReply } from "../types";
import type { CommunityAccess } from "./access";
import { toReplyEdit } from "./drafts";
import { EditForm } from "./EditForm";
import { STRINGS } from "./i18n";
import { ItemActions } from "./ItemActions";
import { ItemFrame } from "./ItemFrame";
import { NEUTRAL_LABEL, StateLabel } from "./labels";

interface ReplyItemProps {
  access: CommunityAccess;
  reply: CommunityReply;
  onChange: (fields: Partial<CommunityReply>) => void;
  onDeleted: () => void;
}

export function ReplyItem({ access, reply, onChange, onDeleted }: ReplyItemProps) {
  const [isEditing, setIsEditing] = useState(false);
  const { language } = access;
  const t = STRINGS[language];
  if (isEditing) {
    return (
      <EditForm
        access={access} item={reply} onClose={() => setIsEditing(false)}
        onSave={async (draft, isAcknowledged) =>
          onChange((await access.client.updateReply(reply.id, toReplyEdit(draft, reply.place, isAcknowledged))).reply)}
      />
    );
  }
  return (
    <ItemFrame
      access={access} item={reply}
      heading={(reply.is_op || reply.state !== "published") && (
        <div className="flex flex-wrap gap-1.5">
          {reply.is_op && <span title={t.opTitle} className={NEUTRAL_LABEL}>{t.op}</span>}
          <StateLabel state={reply.state} language={language} />
        </div>
      )}
    >
      <ItemActions
        access={access} kind="reply" item={reply} onVoted={onChange} onEdit={() => setIsEditing(true)} onDeleted={onDeleted}
      />
    </ItemFrame>
  );
}
