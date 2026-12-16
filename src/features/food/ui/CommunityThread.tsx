"use client";
// One post.
import { useEffect, useState } from "react";
import type { CommunityPost } from "../types";
import { STRINGS, type Language } from "./i18n";
import { PostLabels } from "./labels";
import { LoadFailed } from "./LoadFailed";
import { CARD, MUTED } from "./styles";
import type { CommunityClient } from "./useFeed";
import { ViewHeader } from "./ViewHeader";

interface CommunityThreadProps {
  client: CommunityClient;
  postId: string;
  /** Told each time the post is read. */
  onRead: (post: CommunityPost) => void;
  onBack: () => void;
  language: Language;
}

export function CommunityThread({ client, postId, onRead, onBack, language }: CommunityThreadProps) {
  const t = STRINGS[language];
  const [attempt, setAttempt] = useState(0);
  const [post, setPost] = useState<CommunityPost | null>(null);
  const [failedAttempt, setFailedAttempt] = useState(-1);

  useEffect(() => {
    let isCurrent = true;
    client.getPost(postId).then(
      (detail) => {
        if (!isCurrent) return;
        setPost(detail.post);
        onRead(detail.post);
      },
      () => isCurrent && setFailedAttempt(attempt),
    );
    return () => { isCurrent = false; };
  }, [client, postId, attempt, onRead]);

  return (
    <div className="space-y-3">
      <ViewHeader title={t.thread} onBack={onBack} language={language} />
      {post ? (
        <article className={`${CARD} space-y-1.5 p-4`}>
          <PostLabels post={post} language={language} />
          <h4 className="text-base font-semibold break-words text-[var(--hud-text)]">{post.title}</h4>
        </article>
      ) : failedAttempt === attempt ? (
        <LoadFailed text={t.threadFailed} onRetry={() => setAttempt(attempt + 1)} language={language} />
      ) : <p role="status" className={MUTED}>{t.loading}</p>}
    </div>
  );
}
