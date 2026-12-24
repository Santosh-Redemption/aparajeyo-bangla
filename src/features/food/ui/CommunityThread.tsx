"use client";
// One post with its replies.
import { useLayoutEffect } from "react";
import type { CommunityPost } from "../types";
import type { CommunityAccess } from "./access";
import { FailureText } from "./failure";
import { STRINGS } from "./i18n";
import { LoadFailed } from "./LoadFailed";
import { PostItem } from "./PostItem";
import { ReplyForm } from "./ReplyForm";
import { ReplyItem } from "./ReplyItem";
import { PostSkeletons } from "./Skeletons";
import { MUTED, SECONDARY } from "./styles";
import { useThread } from "./useThread";
import { ViewHeader } from "./ViewHeader";

interface CommunityThreadProps {
  access: CommunityAccess;
  postId: string;
  /** Told each time the post is read or changes. */
  onRead: (post: CommunityPost) => void;
  /** Told when the post is not there any more. */
  onGone: () => void;
  /** Told when its author has deleted it here. */
  onDeleted: () => void;
  onBack: () => void;
}

/** As the API decides it: not a resolved request, a deleted post, or one that only its author can see. */
const takesReplies = ({ state, type, is_resolved }: CommunityPost) => state === "published" && !(type === "request" && is_resolved);

export function CommunityThread({ access, postId, onRead, onGone, onDeleted, onBack }: CommunityThreadProps) {
  const { canWrite, language, onReady } = access;
  const t = STRINGS[language];
  const { thread, failure, retry, loadMore, changePost, changeReply, removeReply, addReply } = useThread(access, postId, onRead, onGone);

  const isLoaded = thread !== null;
  useLayoutEffect(() => {
    if (isLoaded) onReady();
  }, [isLoaded, onReady]);

  return (
    <div className="space-y-3">
      <ViewHeader title={t.thread} onBack={onBack} language={language} />
      {thread ? (
        <>
          <PostItem access={access} post={thread.post} onChange={changePost} onDeleted={onDeleted} />
          <ul className="space-y-2.5">
            {thread.replies.map((reply) => (
              <li key={reply.id}>
                <ReplyItem
                  access={access} reply={reply} onChange={(fields) => changeReply(reply.id, fields)} onDeleted={() => removeReply(reply.id)}
                />
              </li>
            ))}
          </ul>
          {thread.more === "failed" ? <LoadFailed text={t.repliesFailed} onRetry={loadMore} language={language} /> : thread.cursor !== null && (
            <button type="button" disabled={thread.more === "loading"} className={`${SECONDARY} w-full`} onClick={loadMore}>
              {thread.more === "loading" ? t.loading : t.showMore}
            </button>
          )}
          {!takesReplies(thread.post) ? <p className={MUTED}>{t.errors.THREAD_CLOSED}</p>
            : canWrite && <ReplyForm access={access} postId={postId} onReplied={addReply} />}
        </>
      ) : failure?.code === "COMMUNITY_ITEM_NOT_FOUND" ? <FailureText failure={failure} language={language} />
        : failure ? <LoadFailed text={t.threadFailed} onRetry={retry} language={language} />
          : <PostSkeletons label={t.loading} />}
    </div>
  );
}
