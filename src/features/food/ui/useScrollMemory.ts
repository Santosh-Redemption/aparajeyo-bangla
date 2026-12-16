"use client";
// The community has no scroll area of its own: it moves the host's, and brings it back to where the reader was.
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

/** Scroll positions of the host's panel: in the community's last view, and in its feed. */
export interface Positions {
  scroll: number;
  feedScroll: number;
}

type Place = "places" | "feed" | "other";

function scrollerOf(element: Element | null): Element | null {
  for (let parent = element?.parentElement ?? null; parent !== null; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return null;
}

/** Attach `root`. `viewKey` names the community's view inside it; null: Places. `save` is told the positions after each render and at the end. */
export function useScrollMemory<T extends HTMLElement>(
  viewKey: string | null, initial: Positions, save: (positions: Positions) => void,
) {
  const root = useRef<T>(null);
  const positions = useRef(initial);
  /** Where to go once the view's content is there. Null: nowhere. */
  const target = useRef<number | null>(initial.scroll);
  const hasMoved = useRef(false);
  const lastKey = useRef(viewKey);
  const latestSave = useRef(save);

  useEffect(() => {
    latestSave.current = save;
    save(positions.current);
  });

  useLayoutEffect(() => {
    const scroller = scrollerOf(root.current);
    return () => {
      if (lastKey.current !== null && scroller) positions.current = { ...positions.current, scroll: scroller.scrollTop };
      latestSave.current(positions.current);
    };
  }, []);

  useLayoutEffect(() => {
    const before = lastKey.current;
    lastKey.current = viewKey;
    if (!hasMoved.current || before === null || viewKey === null || before === viewKey || root.current === null) return;
    // A view that replaced another starts at its top, and a screen reader hears its title.
    const scroller = scrollerOf(root.current);
    if (target.current === null && scroller) {
      const distance = root.current.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      if (distance < 0) scroller.scrollTop += distance;
    }
    (root.current.querySelector<HTMLElement>("[data-view-heading]") ?? root.current).focus({ preventScroll: true });
  }, [viewKey]);

  /** Call before another view shows. */
  const beforeMove = useCallback((from: Place, to: Place) => {
    const scroll = scrollerOf(root.current)?.scrollTop ?? 0;
    if (from !== "places") positions.current = { ...positions.current, scroll };
    if (from === "feed") positions.current = { scroll, feedScroll: scroll };
    target.current = from === "places" ? positions.current.scroll : to === "feed" ? positions.current.feedScroll : null;
    hasMoved.current = true;
  }, []);

  /** Call when the view's content is there. */
  const onReady = useCallback(() => {
    const scroller = scrollerOf(root.current);
    const top = target.current;
    target.current = null;
    // The first content comes by itself: someone who has scrolled meanwhile is not moved.
    if (!scroller || top === null || (!hasMoved.current && scroller.scrollTop > 0)) return;
    scroller.scrollTop = top;
  }, []);

  return { root, beforeMove, onReady };
}
