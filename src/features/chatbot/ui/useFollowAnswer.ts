"use client";
// Keeps a new answer in view without taking the page from the reader. The list follows new text
// only until the question reaches the top, so the answer can always be read from its first line.
// Scrolling up stops it; returning to the end, or asking again, starts it.
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const TOP_GAP = 12;
const AT_END = 24;

/** The question to stop at carries `data-last-question`. The list must be positioned (`relative`). */
export function useFollowAnswer(listRef: RefObject<HTMLElement | null>, questionId: string | undefined, content: unknown) {
  const following = useRef(true);
  const lastTop = useRef(0);

  const follow = useCallback(() => {
    const el = listRef.current;
    if (!el || !following.current) return;
    const end = el.scrollHeight - el.clientHeight;
    const question = el.querySelector<HTMLElement>("[data-last-question]");
    // A very long question gives way once half the view is needed for its answer.
    const stop = question
      ? Math.max(question.offsetTop - TOP_GAP, question.offsetTop + question.offsetHeight - el.clientHeight / 2)
      : end;
    const to = Math.min(end, stop);
    if (to > el.scrollTop) el.scrollTop = to;
    lastTop.current = el.scrollTop;
  }, [listRef]);

  useLayoutEffect(() => { following.current = true; }, [questionId]);
  useLayoutEffect(follow, [follow, content]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const onScroll = () => {
      const atEnd = el.scrollHeight - el.clientHeight - el.scrollTop <= AT_END;
      if (atEnd) following.current = true;
      else if (el.scrollTop < lastTop.current - 1) following.current = false;
      lastTop.current = el.scrollTop;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    // The keyboard opening shortens the list.
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(follow);
    ro?.observe(el);
    return () => { el.removeEventListener("scroll", onScroll); ro?.disconnect(); };
  }, [listRef, follow]);
}
