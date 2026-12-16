"use client";
// The post of an open thread.
import { useState } from "react";
import type { CommunityPost } from "../types";
import type { CommunityAccess } from "./access";
import { toPostEdit } from "./drafts";
import { EditForm } from "./EditForm";
import { ItemActions } from "./ItemActions";
import { ItemFrame } from "./ItemFrame";
import { PostLabels } from "./labels";

interface PostItemProps {
  access: CommunityAccess;
  post: CommunityPost;
  onChange: (fields: Partial<CommunityPost>) => void;
  onDeleted: () => void;
}

export function PostItem({ access, post, onChange, onDeleted }: PostItemProps) {
  const [isEditing, setIsEditing] = useState(false);
  if (isEditing) {
    return (
      <EditForm
        access={access} item={post} onClose={() => setIsEditing(false)}
        onSave={async (draft, isAcknowledged) =>
          onChange((await access.client.updatePost(post.id, toPostEdit(draft, post.place, isAcknowledged))).post)}
      />
    );
  }

  const resolve = async (isResolved: boolean) => onChange((await access.client.updatePost(post.id, { is_resolved: isResolved })).post);
  return (
    <ItemFrame
      access={access} item={post}
      heading={(
        <>
          <div className="flex flex-wrap gap-1.5"><PostLabels post={post} language={access.language} /></div>
          {post.title !== null && <h4 className="text-base font-semibold break-words text-[var(--hud-text)]">{post.title}</h4>}
        </>
      )}
    >
      <ItemActions
        access={access} kind="post" item={post} onVoted={onChange} onEdit={() => setIsEditing(true)} onDeleted={onDeleted}
        onResolve={post.type === "discussion" ? undefined : resolve}
      />
    </ItemFrame>
  );
}
