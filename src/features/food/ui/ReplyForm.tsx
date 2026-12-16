"use client";
// The form under a thread.
import type { CommunityReply } from "../types";
import type { CommunityAccess } from "./access";
import { toReplyInput } from "./drafts";
import { STRINGS } from "./i18n";
import { ItemForm } from "./ItemForm";
import type { Draft } from "./storage";
import { useDraft } from "./useDraft";

interface ReplyFormProps {
  access: CommunityAccess;
  postId: string;
  onReplied: (reply: CommunityReply) => void;
}

export function ReplyForm({ access, postId, onReplied }: ReplyFormProps) {
  const { draft, change, finish } = useDraft(access.districtId, postId);

  async function send(sent: Draft, isAcknowledged: boolean) {
    const { reply } = await access.client.createReply(postId, toReplyInput(sent, isAcknowledged));
    finish(sent);
    onReplied(reply);
  }

  return (
    <ItemForm
      access={access} shape="reply" draft={draft} onChange={change} onSend={send} sendLabel={STRINGS[access.language].reply}
    />
  );
}
