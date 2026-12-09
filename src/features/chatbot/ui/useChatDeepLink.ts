"use client";
// Deep-link adapter (ADR-0003): the host owns the Map store and passes `navigate(url)`; the panel
// never touches it. Source links are relative (`/?…`, contract §5.2), so they can't leave the site.
import { useCallback } from "react";

export type Navigate = (url: string) => void;

/** The link if it is a same-origin relative Map URL, else null. */
export function toSafeMapPath(link: string | null | undefined): string | null {
  if (!link || !link.startsWith("/?")) return null;
  if (link.includes("\\")) return null;
  return link;
}

const defaultNavigate: Navigate = (url) => window.location.assign(url);

/** Returns `open(source)`: true if it navigated, false when the Source has no Map target. */
export function useChatDeepLink(navigate: Navigate = defaultNavigate) {
  return useCallback(
    (source: { deep_link: string | null }): boolean => {
      const path = toSafeMapPath(source.deep_link);
      if (!path) return false;
      navigate(path);
      return true;
    },
    [navigate],
  );
}
