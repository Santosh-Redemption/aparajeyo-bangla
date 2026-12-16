"use client";
// The feed's data: its filters, its pages and the district's count.
import { useEffect, useState } from "react";
import type { FoodService } from "../foodService";
import type { CommunityMode, CommunityPost, CommunityPostSort, CommunityPostsQueryParams, CommunityPostType } from "../types";

export type CommunityClient = ReturnType<FoodService["community"]>;

export interface Filters {
  type: CommunityPostType | null;
  isOpen: boolean;
  isMine: boolean;
  sort: CommunityPostSort;
}

export const NO_FILTERS: Filters = { type: null, isOpen: false, isMine: false, sort: "activity" };

const queryOf = (districtId: string, { type, isOpen, isMine, sort }: Filters): CommunityPostsQueryParams => ({
  district_id: districtId,
  ...(type ? { type } : {}),
  ...(isOpen ? { open: "true" } : {}),
  ...(isMine ? { mine: "true" } : {}),
  ...(sort === NO_FILTERS.sort ? {} : { sort }),
});

/** The first answer also tells whether there is a community at all, so `summary` outlives every later failure. */
interface Summary {
  mode: CommunityMode;
  count: number;
}

const PAGE_SIZE = 20;
const PAGE_SIZE_MAX = 50;

/** One load from the top. A new object, even with equal values, loads again. */
interface FeedRequest {
  filters: Filters;
  /** More than a page, to bring back a longer list. */
  limit?: number;
}

interface Pages {
  /** The request that these pages answer. */
  request: FeedRequest;
  posts: CommunityPost[];
  cursor: string | null;
  hasFailed: boolean;
  more: "idle" | "loading" | "failed";
}

/** As many posts as were shown, within what one page may hold. */
const limitFor = (shown: number) => (shown > PAGE_SIZE ? { limit: Math.min(shown, PAGE_SIZE_MAX) } : {});

/** Votes and replies move posts between two page requests, so an ID can come twice. */
const withoutRepeats = (shown: CommunityPost[], next: CommunityPost[]) => {
  const ids = new Set(shown.map(({ id }) => id));
  return [...shown, ...next.filter(({ id }) => !ids.has(id))];
};

export function useFeed(client: CommunityClient, districtId: string) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [request, setRequest] = useState<FeedRequest>({ filters: NO_FILTERS });
  const [pages, setPages] = useState<Pages | null>(null);
  /** The reader's own posts in any answer so far, by ID, for the "new replies" dot. */
  const [own, setOwn] = useState<Readonly<Record<string, CommunityPost>>>({});
  const { filters } = request;

  const remember = (posts: CommunityPost[]) =>
    setOwn((before) => ({ ...before, ...Object.fromEntries(posts.filter((post) => post.is_mine).map((post) => [post.id, post])) }));

  useEffect(() => {
    let isCurrent = true;
    client.listPosts({ ...queryOf(districtId, request.filters), ...(request.limit ? { limit: request.limit } : {}) }).then(
      (answer) => {
        if (!isCurrent) return;
        setSummary({ mode: answer.mode, count: answer.district_post_count });
        remember(answer.items);
        setPages({ request, posts: answer.items, cursor: answer.next_cursor, hasFailed: false, more: "idle" });
      },
      // Until a first answer, `summary` stays null and only Places shows.
      () => isCurrent && setPages({ request, posts: [], cursor: null, hasFailed: true, more: "idle" }),
    );
    return () => { isCurrent = false; };
  }, [client, districtId, request]);

  const posts = pages?.posts ?? [];

  async function loadMore() {
    if (!pages?.cursor || pages.more === "loading") return;
    const { request: loaded, cursor } = pages;
    // Another filter, or a reload, may replace the list while this page is on its way.
    const update = (change: (current: Pages) => Pages) =>
      setPages((current) => (current?.request === loaded ? change(current) : current));
    update((current) => ({ ...current, more: "loading" }));
    try {
      const answer = await client.listPosts({ ...queryOf(districtId, loaded.filters), cursor });
      remember(answer.items);
      update((current) => ({
        ...current, posts: withoutRepeats(current.posts, answer.items), cursor: answer.next_cursor, more: "idle",
      }));
    } catch {
      update((current) => ({ ...current, more: "failed" }));
    }
  }

  return {
    summary,
    filters,
    setFilters: (next: Filters) => setRequest({ filters: next }),
    /** Asks for the same posts again. */
    reload: () => setRequest({ filters, ...limitFor(posts.length) }),
    posts,
    own,
    isLoading: pages?.request !== request,
    hasFailed: pages?.hasFailed ?? false,
    hasMore: Boolean(pages?.cursor),
    more: pages?.more ?? "idle",
    loadMore,
  };
}

export type Feed = ReturnType<typeof useFeed>;
