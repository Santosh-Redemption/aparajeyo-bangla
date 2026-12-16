"use client";
// A post in the feed. The whole card opens its thread.
import type { CommunityPost } from "../types";
import { Dot, PostLabels } from "./labels";
import { formatCount, formatTime, STRINGS, type Language } from "./i18n";
import { CARD_BUTTON, MUTED } from "./styles";

interface PostCardProps {
  post: CommunityPost;
  isUnread: boolean;
  onOpen: () => void;
  language: Language;
}

export function PostCard({ post, isUnread, onOpen, language }: PostCardProps) {
  const t = STRINGS[language];
  return (
    <button type="button" className={`${CARD_BUTTON} space-y-1.5`} onClick={onOpen}>
      <span className="flex flex-wrap items-center gap-1.5">
        <PostLabels post={post} language={language} />
        {isUnread && <Dot label={t.newReplies} />}
      </span>
      {post.title !== null && <span className="block text-sm font-semibold break-words text-[var(--hud-text)]">{post.title}</span>}
      {post.body !== null && <span className="line-clamp-2 text-sm break-words text-[var(--hud-text-muted)]">{post.body}</span>}
      <span className={`${MUTED} block`}>
        {post.author_tag !== null && `${post.author_name ?? t.guest} · ${post.author_tag} · `}{formatTime(post.created_at, language)}
      </span>
      <span className={`${MUTED} block tabular-nums`}>
        {t.votes(formatCount(post.vote_count, language))} · {t.replies(formatCount(post.reply_count, language))}
      </span>
    </button>
  );
}
