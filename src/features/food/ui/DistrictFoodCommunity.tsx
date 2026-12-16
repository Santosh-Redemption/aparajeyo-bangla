"use client";
// The food community of one district (contract v0.7 §2.7, "Mounting the UI"). The host mounts it around the
// Places content of the Food tab; it never touches the Map store.
import { useCallback, useMemo, useState, type ReactNode } from "react";
import type { FoodService } from "../foodService";
import type { CommunityPost, LngLat } from "../types";
import { CommunityFeed, type Prompt } from "./CommunityFeed";
import { CommunityThread } from "./CommunityThread";
import { Composer } from "./Composer";
import { startDraft } from "./drafts";
import { formatCount, STRINGS } from "./i18n";
import { canPersist, markSeen, readSeen, readWhereabouts, type View, type Whereabouts, writeDraft, writeWhereabouts } from "./storage";
import { segment } from "./styles";
import { NO_FILTERS, useFeed } from "./useFeed";
import { useScrollMemory } from "./useScrollMemory";

export interface DistrictFoodCommunityProps {
  /** 6-char ADM2_PCODE. */
  districtId: string;
  /** In `language`. */
  districtName: string;
  language: "en" | "bn";
  service: FoodService;
  /** The guest's per-device token. Without one the community is readable only. */
  authorToken: string | undefined;
  onOpenPlace: (id: string, coordinates: LngLat) => void;
  /** The Places content. */
  children: ReactNode;
}

/** Everything inside belongs to one district, so another district starts afresh. */
export function DistrictFoodCommunity(props: DistrictFoodCommunityProps) {
  return <Community key={props.districtId} {...props} />;
}

const FEED: View = { name: "feed" };

const keyOf = (view: View) => (view.name === "thread" ? view.postId : view.name);

function Community({ districtId, districtName, language, service, authorToken, onOpenPlace, children }: DistrictFoodCommunityProps) {
  const t = STRINGS[language];
  const client = useMemo(() => service.community(authorToken), [service, authorToken]);
  const [isPersistent] = useState(canPersist);
  const isAuthor = isPersistent && authorToken !== undefined;
  const [before] = useState(() => startingPoint(districtId, isAuthor));
  const feed = useFeed(client, districtId, before);
  const [view, setView] = useState<View>(before.view);
  const [seen, setSeen] = useState(readSeen);
  const [isCommunityOpen, setIsCommunityOpen] = useState(before.isCommunityOpen);

  const { summary } = feed;
  const isShown = summary !== null && summary.mode !== "off";
  const canWrite = isAuthor && summary?.mode === "on";
  // While nobody can write, a stored composer waits behind the feed.
  const shownView = view.name === "composer" && !canWrite ? FEED : view;

  const { root, beforeMove, onReady } = useScrollMemory<HTMLDivElement>(isShown && isCommunityOpen ? keyOf(shownView) : null, before, (positions) =>
    writeWhereabouts(districtId, {
      isCommunityOpen, view, filters: feed.filters, shown: summary === null ? before.shown : feed.posts.length, ...positions,
    }));

  const placeOf = ({ name }: View) => (name === "feed" ? "feed" : "other");

  function go(next: View) {
    beforeMove(placeOf(shownView), placeOf(next));
    setView(next);
  }

  function toggleCommunity(isOpen: boolean) {
    if (isOpen === isCommunityOpen) return;
    beforeMove(isOpen ? "places" : placeOf(shownView), isOpen ? placeOf(shownView) : "places");
    setIsCommunityOpen(isOpen);
  }

  /** Its author has now seen everything up to the last activity. */
  const { replace } = feed;
  const markRead = useCallback((post: CommunityPost) => {
    if (post.is_mine) setSeen(markSeen(post.id, post.last_activity_at));
    replace(post);
  }, [replace]);

  function compose(prompt?: Prompt) {
    if (prompt) startDraft(districtId, districtName, prompt);
    go({ name: "composer" });
  }

  function showPosted(post: CommunityPost) {
    markRead(post);
    feed.reload();
    go({ name: "thread", postId: post.id });
  }

  function leaveDeleted(postId: string) {
    writeDraft(null, districtId, postId);
    feed.forget(postId);
    feed.reload();
    go(FEED);
  }

  const isUnread = (post: CommunityPost) =>
    post.is_mine && post.reply_count > 0 && Date.parse(post.last_activity_at) > Date.parse(seen[post.id] ?? post.created_at);

  const access = { client, service, districtId, language, isAuthor, canWrite, onOpenPlace, onReady, onUnavailable: feed.reload };
  return (
    <div ref={root} tabIndex={-1} className="space-y-4 focus:outline-none">
      {isShown && (
        <div role="group" aria-label={t.switcher} className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100/90 p-1 dark:bg-slate-900/90">
          <button type="button" aria-pressed={!isCommunityOpen} className={segment(!isCommunityOpen)} onClick={() => toggleCommunity(false)}>
            {t.places}
          </button>
          <button type="button" aria-pressed={isCommunityOpen} className={segment(isCommunityOpen)} onClick={() => toggleCommunity(true)}>
            {t.community(formatCount(summary.count, language))}
          </button>
        </div>
      )}
      {!isShown || !isCommunityOpen ? children : shownView.name === "composer" ? (
        <Composer access={access} onPosted={showPosted} onBack={() => go(FEED)} />
      ) : shownView.name === "thread" ? (
        <CommunityThread
          key={shownView.postId} access={access} postId={shownView.postId} onRead={markRead}
          onGone={feed.reload} onDeleted={() => leaveDeleted(shownView.postId)} onBack={() => go(FEED)}
        />
      ) : (
        <CommunityFeed
          access={access} feed={feed} districtName={districtName} onCompose={canWrite ? compose : undefined}
          onOpen={(post) => go({ name: "thread", postId: post.id })} isUnread={isUnread}
        />
      )}
    </div>
  );
}

const AT_PLACES: Whereabouts = { isCommunityOpen: false, view: FEED, filters: NO_FILTERS, shown: 0, scroll: 0, feedScroll: 0 };

/** Where the guest was, or Places. Without a token the API refuses "Mine". */
function startingPoint(districtId: string, isAuthor: boolean): Whereabouts {
  const stored = readWhereabouts(districtId) ?? AT_PLACES;
  return stored.filters.isMine && !isAuthor ? { ...stored, filters: NO_FILTERS } : stored;
}
