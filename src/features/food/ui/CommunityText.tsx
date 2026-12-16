"use client";
// Guests' text: plain text, in which only links to the allowed hosts become links (ADR-F12). Never HTML.
import { Fragment } from "react";
import { splitAllowedLinks } from "../contract/contact";

export function CommunityText({ text }: { text: string }) {
  return (
    <p className="text-sm leading-relaxed break-words whitespace-pre-wrap text-[var(--hud-text)]">
      {splitAllowedLinks(text).map(({ text: piece, href }, index) => href === undefined ? <Fragment key={index}>{piece}</Fragment> : (
        // The whole address shows, so the domain does too. dir keeps invisible marks around it from reordering it.
        <a
          key={index} href={href} target="_blank" rel="noopener noreferrer nofollow ugc" dir="ltr"
          className="font-medium wrap-anywhere text-[var(--map-brand)] underline underline-offset-2"
        >
          {piece}
        </a>
      ))}
    </p>
  );
}
