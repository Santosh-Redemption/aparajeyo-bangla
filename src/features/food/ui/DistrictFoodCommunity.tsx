"use client";
// The food community of one district (contract v0.7 §2.7, "Mounting the UI"). The host mounts it around the
// Places content of the Food tab; it never touches the Map store.
import { useCallback, useMemo, useState, type ReactNode } from "react";
import type { FoodService } from "../foodService";
import type { CommunityPost, LngLat } from "../types";
import { CommunityFeed, type Prompt } from "./CommunityFeed";
import { CommunityThread } from "./CommunityThread";
import { Composer, EMPTY_DRAFT } from "./Composer";
import { formatCount, STRINGS } from "./i18n";
import { canPersist, markSeen, readSeen } from "./storage";
import { segment } from "./styles";
import { useFeed } from "./useFeed";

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

type View = { name: "feed" } | { name: "composer" } | { name: "thread"; postId: string };
const FEED: View = { name: "feed" };

function Community({ districtId, districtName, language, service, authorToken, children }: DistrictFoodCommunityProps) {
  const t = STRINGS[language];
  const client = useMemo(() => service.community(authorToken), [service, authorToken]);
  const feed = useFeed(client, districtId);
  const [view, setView] = useState<View>(FEED);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [seen, setSeen] = useState(readSeen);
  const [isPersistent] = useState(canPersist);
  const [isCommunityOpen, setIsCommunityOpen] = useState(false);

  const { summary } = feed;
  const isAuthor = isPersistent && authorToken !== undefined;
  const canWrite = isAuthor && summary?.mode === "on";

  function compose(prompt?: Prompt) {
    if (prompt) setDraft({ ...draft, ...prompt });
    setView({ name: "composer" });
  }

  const isUnread = (post: CommunityPost) =>
    post.is_mine && post.reply_count > 0 && Date.parse(post.last_activity_at) > Date.parse(seen[post.id] ?? post.created_at);

  /** Its author has now seen everything up to the last activity. */
  const readPost = useCallback((post: CommunityPost) => {
    if (post.is_mine) setSeen(markSeen(post.id, post.last_activity_at));
  }, []);

  const isShown = summary !== null && summary.mode !== "off";
  return (
    <div className="space-y-4">
      {isShown && (
        <div role="group" aria-label={t.switcher} className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100/90 p-1 dark:bg-slate-900/90">
          <button type="button" aria-pressed={!isCommunityOpen} className={segment(!isCommunityOpen)} onClick={() => setIsCommunityOpen(false)}>
            {t.places}
          </button>
          <button type="button" aria-pressed={isCommunityOpen} className={segment(isCommunityOpen)} onClick={() => setIsCommunityOpen(true)}>
            {t.community(formatCount(summary.count, language))}
          </button>
        </div>
      )}
      {!isShown || !isCommunityOpen ? children : view.name === "composer" && canWrite ? (
        <Composer draft={draft} onChange={setDraft} onBack={() => setView(FEED)} language={language} />
      ) : view.name === "thread" ? (
        <CommunityThread
          key={view.postId} client={client} postId={view.postId} onRead={readPost} onBack={() => setView(FEED)} language={language}
        />
      ) : (
        <CommunityFeed
          feed={feed} districtName={districtName} isAuthor={isAuthor} onCompose={canWrite ? compose : undefined}
          onOpen={(post) => setView({ name: "thread", postId: post.id })} isUnread={isUnread} language={language}
        />
      )}
    </div>
  );
}
