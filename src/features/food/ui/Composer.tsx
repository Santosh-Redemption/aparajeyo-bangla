"use client";
// The view for a new post.
import type { CommunityPost } from "../types";
import type { CommunityAccess } from "./access";
import { toPostInput } from "./drafts";
import { STRINGS } from "./i18n";
import { ItemForm } from "./ItemForm";
import type { Draft } from "./storage";
import { MUTED } from "./styles";
import { useDraft } from "./useDraft";
import { ViewHeader } from "./ViewHeader";

interface ComposerProps {
  access: CommunityAccess;
  onPosted: (post: CommunityPost) => void;
  onBack: () => void;
}

export function Composer({ access, onPosted, onBack }: ComposerProps) {
  const { client, districtId, language } = access;
  const t = STRINGS[language];
  const { draft, change, finish } = useDraft(districtId);

  async function send(sent: Draft, isAcknowledged: boolean) {
    const { post } = await client.createPost(toPostInput(sent, districtId, isAcknowledged));
    finish(sent);
    onPosted(post);
  }

  return (
    <div className="space-y-3">
      <ViewHeader title={t.newPost} onBack={onBack} language={language} />
      <ItemForm access={access} shape="post" draft={draft} onChange={change} onSend={send} sendLabel={t.post}>
        <p className={MUTED}>{t.controlNotice}</p>
      </ItemForm>
    </div>
  );
}
