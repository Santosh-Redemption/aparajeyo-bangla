"use client";
// What a post and a reply look like, apart from their buttons.
import type { ReactNode } from "react";
import type { CommunityPost, CommunityReply } from "../types";
import type { CommunityAccess } from "./access";
import { CommunityText } from "./CommunityText";
import { formatTime, STRINGS } from "./i18n";
import { PlaceCard } from "./PlaceCard";
import { CARD, MUTED } from "./styles";

interface ItemFrameProps {
  access: CommunityAccess;
  item: CommunityPost | CommunityReply;
  /** Marks, and the post's title. */
  heading: ReactNode;
  children?: ReactNode;
}

export function ItemFrame({ access, item, heading, children }: ItemFrameProps) {
  const { language } = access;
  const t = STRINGS[language];
  return (
    <article className={`${CARD} space-y-2 p-4`}>
      {heading}
      <p className={MUTED}>
        {item.author_tag !== null && <span className="font-semibold text-[var(--hud-text)]">{item.author_name ?? t.guest} · {item.author_tag}</span>}
        {item.author_tag !== null && " · "}
        {formatTime(item.created_at, language)}
        {item.edited_at !== null && ` · ${t.edited}`}
      </p>
      {item.body !== null && <CommunityText text={item.body} />}
      {item.place !== null && <PlaceCard access={access} place={item.place} />}
      {item.expires_at !== null && <p className={MUTED}>{t.expires(formatTime(item.expires_at, language))}</p>}
      {children}
    </article>
  );
}
