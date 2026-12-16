"use client";
// One thread's data: the post and the replies read so far, oldest first.
import { useEffect, useState } from "react";
import type { CommunityPost, CommunityReply } from "../types";
import type { CommunityAccess } from "./access";
import { type Failure, toFailure } from "./failure";

interface Thread {
  post: CommunityPost;
  replies: CommunityReply[];
  cursor: string | null;
  more: "idle" | "loading" | "failed";
}

/**
 * Adds `next` to the replies shown. The newer copy of a reply wins. A reply that was just written is newer than
 * the pages not read yet, so the order is by time again after each page.
 */
function merge(shown: CommunityReply[], next: CommunityReply[]): CommunityReply[] {
  const byId = new Map([...shown, ...next].map((reply) => [reply.id, reply]));
  return [...byId.values()].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || (a.id < b.id ? -1 : 1));
}

const publishedIn = (replies: CommunityReply[]) => replies.filter(({ state }) => state === "published").length;

/** The post counts its published replies, as the API does. */
const withReplies = ({ post, replies: before }: Thread, replies: CommunityReply[]): Pick<Thread, "post" | "replies"> =>
  ({ replies, post: { ...post, reply_count: post.reply_count + publishedIn(replies) - publishedIn(before) } });

/** `onRead` is told the post when it is read and whenever it changes; `onGone`, that it is not there any more. Both must be stable. */
export function useThread(access: CommunityAccess, postId: string, onRead: (post: CommunityPost) => void, onGone: () => void) {
  const { client, onUnavailable } = access;
  const [attempt, setAttempt] = useState(0);
  const [thread, setThread] = useState<Thread | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);

  useEffect(() => {
    let isCurrent = true;
    client.getPost(postId).then(
      ({ post, replies }) =>
        isCurrent && setThread({ post, replies: replies.items, cursor: replies.next_cursor, more: "idle" }),
      (err: unknown) => {
        if (!isCurrent) return;
        const reason = toFailure(err);
        setFailure(reason);
        if (reason.code === "COMMUNITY_ITEM_NOT_FOUND") onGone();
        if (reason.code === "COMMUNITY_UNAVAILABLE") onUnavailable();
      },
    );
    return () => { isCurrent = false; };
  }, [client, postId, attempt, onGone, onUnavailable]);

  // The feed behind this thread shows the same post.
  const post = thread?.post;
  useEffect(() => {
    if (post) onRead(post);
  }, [post, onRead]);

  const update = (change: (current: Thread) => Partial<Thread>) =>
    setThread((current) => current && { ...current, ...change(current) });

  function retry() {
    setFailure(null);
    setAttempt(attempt + 1);
  }

  async function loadMore() {
    if (!thread?.cursor || thread.more === "loading") return;
    update(() => ({ more: "loading" }));
    try {
      const page = await client.listReplies(postId, { cursor: thread.cursor });
      update((current) => ({ replies: merge(current.replies, page.items), cursor: page.next_cursor, more: "idle" }));
    } catch {
      update(() => ({ more: "failed" }));
    }
  }

  const changePost = (fields: Partial<CommunityPost>) =>
    update(({ post }) => ({ post: { ...post, ...fields } }));

  const changeReply = (id: string, fields: Partial<CommunityReply>) =>
    update((current) => withReplies(current, current.replies.map((reply) => (reply.id === id ? { ...reply, ...fields } : reply))));

  const removeReply = (id: string) =>
    update((current) => withReplies(current, current.replies.filter((reply) => reply.id !== id)));

  /** Adds the reader's new reply. A pending one is not public, so it does not count as activity. */
  const addReply = (reply: CommunityReply) =>
    update((current) => {
      const next = withReplies(current, merge(current.replies, [reply]));
      return reply.state === "published" ? { ...next, post: { ...next.post, last_activity_at: reply.created_at } } : next;
    });

  return { thread, failure, retry, loadMore, changePost, changeReply, removeReply, addReply };
}
