"use client";
// The posts of a district, with their filters.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { COMMUNITY_POST_SORTS, COMMUNITY_POST_TYPES } from "../contract/enums";
import type { CommunityPost, CommunityPostSort, CommunityPostType } from "../types";
import type { CommunityAccess } from "./access";
import { formatCount, STRINGS, type Language } from "./i18n";
import { Dot } from "./labels";
import { LoadFailed } from "./LoadFailed";
import { PostCard } from "./PostCard";
import { PostSkeletons } from "./Skeletons";
import type { Filters } from "./storage";
import { CARD, MUTED, pill, POPOVER, PRIMARY, QUIET, SECONDARY, TOOLBAR_CONTROL } from "./styles";
import { type Feed, NO_FILTERS } from "./useFeed";

interface CommunityFeedProps {
  access: CommunityAccess;
  feed: Feed;
  districtName: string;
  /** Opens the composer. Absent when nothing can be posted. */
  onCompose: ((prompt?: Prompt) => void) | undefined;
  onOpen: (post: CommunityPost) => void;
  /** Whether an own post has replies that its author has not seen. */
  isUnread: (post: CommunityPost) => boolean;
}

export interface Prompt {
  type: CommunityPostType;
  title: string;
}

export function CommunityFeed(props: CommunityFeedProps) {
  const { feed, onCompose, isUnread } = props;
  const { isAuthor, language, onReady } = props.access;
  const t = STRINGS[language];
  const { isLoading } = feed;
  useLayoutEffect(() => {
    if (!isLoading) onReady();
  }, [isLoading, onReady]);

  return (
    <div className="space-y-3">
      {!isAuthor && <p className={MUTED}>{t.storageBlocked}</p>}
      {feed.summary?.mode === "read_only" && <p className={MUTED}>{t.readOnly}</p>}
      {onCompose && <button type="button" className={PRIMARY} onClick={() => onCompose()}>{t.writePost}</button>}
      <FeedFilters
        filters={feed.filters} onChange={feed.setFilters} isAuthor={isAuthor}
        hasUnread={Object.values(feed.own).some(isUnread)} language={language}
      />
      <Posts {...props} />
    </div>
  );
}

function Posts({ access: { language }, feed, districtName, onCompose, onOpen, isUnread }: CommunityFeedProps) {
  const t = STRINGS[language];
  if (feed.isLoading) return <PostSkeletons label={t.loading} />;
  if (feed.hasFailed) return <LoadFailed text={t.postsFailed} onRetry={feed.reload} language={language} />;
  if (feed.posts.length === 0) {
    const { type, isOpen, isMine } = feed.filters;
    if (isMine) return <p className={MUTED}>{t.noneOfMine}</p>;
    if (type !== null || isOpen) return <p className={MUTED}>{t.noMatch}</p>;
    return <EmptyDistrict districtName={districtName} onCompose={onCompose} language={language} />;
  }
  return (
    <>
      <ul className="space-y-2.5">
        {feed.posts.map((post) => (
          <li key={post.id}>
            <PostCard post={post} isUnread={isUnread(post)} onOpen={() => onOpen(post)} language={language} />
          </li>
        ))}
      </ul>
      {feed.more === "failed" && <LoadFailed text={t.postsFailed} onRetry={feed.loadMore} language={language} />}
      {feed.hasMore && feed.more !== "failed" && (
        <button type="button" disabled={feed.more === "loading"} className={`${SECONDARY} w-full`} onClick={feed.loadMore}>
          {feed.more === "loading" ? t.loading : t.showMore}
        </button>
      )}
    </>
  );
}

/** Says honestly that nobody has written yet. The prompts are offers to write, never made-up posts. */
function EmptyDistrict({ districtName, onCompose, language }: Pick<CommunityFeedProps, "districtName" | "onCompose"> & { language: Language }) {
  const t = STRINGS[language];
  return (
    <div className={`${CARD} space-y-2.5 p-4`}>
      <p className="text-sm font-medium text-[var(--hud-text)]">{t.empty(districtName)}</p>
      {onCompose && COMMUNITY_POST_TYPES.map((type) => {
        const title = t.prompts[type](districtName);
        return <button key={type} type="button" className={`${SECONDARY} w-full`} onClick={() => onCompose({ type, title })}>{title}</button>;
      })}
    </div>
  );
}

interface FeedFiltersProps {
  filters: Filters;
  onChange: (filters: Filters) => void;
  isAuthor: boolean;
  hasUnread: boolean;
  language: Language;
}

function FeedFilters({ filters, onChange, isAuthor, hasUnread, language }: FeedFiltersProps) {
  const t = STRINGS[language];
  const { type, isOpen, isMine } = filters;
  const count = (type === null ? 0 : 1) + (isOpen ? 1 : 0) + (isMine ? 1 : 0);
  const [isShown, setIsShown] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isShown) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setIsShown(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setIsShown(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [isShown]);

  const toggle = (label: string, isSelected: boolean, next: Partial<Filters>, mark?: ReactNode) => (
    <button key={label} type="button" aria-pressed={isSelected} className={pill(isSelected)} onClick={() => onChange({ ...filters, ...next })}>
      {label}{mark}
    </button>
  );
  return (
    <div className="flex items-center justify-between gap-2">
      <div ref={root} className="relative min-w-0">
        <button
          ref={trigger} type="button" aria-haspopup="dialog" aria-expanded={isShown} className={TOOLBAR_CONTROL}
          onClick={() => setIsShown(!isShown)}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" />
          </svg>
          <span className="truncate">{count === 0 ? t.filter : t.filterActive(formatCount(count, language))}</span>
          {hasUnread && <Dot label={t.newReplies} />}
        </button>
        {isShown && (
          <div role="dialog" aria-label={t.filters} className={POPOVER}>
            <div role="group" aria-label={t.typeGroup} className="space-y-1.5">
              <p className={MUTED}>{t.typeGroup}</p>
              <div className="flex flex-wrap gap-1.5">
                {toggle(t.all, type === null, { type: null })}
                {COMMUNITY_POST_TYPES.map((each) =>
                  // A discussion is never open or resolved, so the two filters together would always be empty.
                  toggle(t.types[each], type === each, { type: type === each ? null : each, isOpen: isOpen && each !== "discussion" }))}
              </div>
            </div>
            <div role="group" aria-label={t.viewGroup} className="space-y-1.5">
              <p className={MUTED}>{t.viewGroup}</p>
              <div className="flex flex-wrap gap-1.5">
                {toggle(t.open, isOpen, { isOpen: !isOpen, type: type === "discussion" ? null : type })}
                {isAuthor && toggle(t.mine, isMine, { isMine: !isMine }, hasUnread && <Dot label={t.newReplies} />)}
              </div>
            </div>
            {count > 0 && (
              <button type="button" className={`${QUIET} text-[var(--lens-food)]`} onClick={() => onChange({ ...NO_FILTERS, sort: filters.sort })}>
                {t.reset}
              </button>
            )}
          </div>
        )}
      </div>
      <select
        aria-label={t.sortBy}
        value={filters.sort}
        onChange={(event) => onChange({ ...filters, sort: event.target.value as CommunityPostSort })}
        className={`${TOOLBAR_CONTROL} w-auto min-w-0 max-w-[60%] truncate`}
      >
        {COMMUNITY_POST_SORTS.map((sort) => <option key={sort} value={sort}>{t.sorts[sort]}</option>)}
      </select>
    </div>
  );
}
