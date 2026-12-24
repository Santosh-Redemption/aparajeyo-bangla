'use client';

import { useEffect, useState } from 'react';

interface UseReplayInViewOptions {
  enterThreshold?: number;
}

interface UseReplayInViewResult {
  isActive: boolean;
  /** `0` before the section has been seen, `1` from then on. */
  playCount: number;
}

/**
 * Calls `onEnter` the first time `el` is far enough into view, then stops watching. Tall stacked
 * sections on small screens count once enough of the viewport is filled, since their full ratio
 * cannot reach the threshold.
 */
export function observeFirstEntry(
  el: Element,
  enterThreshold: number,
  onEnter: () => void
): () => void {
  const clampedThreshold = Math.max(0.05, Math.min(0.95, enterThreshold));
  let entered = false;

  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries[0];
      if (entered || !entry || !entry.isIntersecting || entry.intersectionRatio <= 0) return;

      const viewportH = window.innerHeight || 800;
      const tallEnough =
        entry.boundingClientRect.height > viewportH * 0.85 &&
        entry.intersectionRect.height >= viewportH * Math.min(clampedThreshold, 0.28);

      if (entry.intersectionRatio >= clampedThreshold || tallEnough) {
        entered = true;
        observer.disconnect();
        onEnter();
      }
    },
    { threshold: [0, clampedThreshold] }
  );

  observer.observe(el);
  return () => observer.disconnect();
}

/**
 * Scroll reveal that plays once per visit: `isActive` turns on when the element first comes into
 * view and stays on, so scrolling back never hides or replays what has been read.
 */
export function useReplayInView(
  ref: React.RefObject<Element | null>,
  options: UseReplayInViewOptions = {}
): UseReplayInViewResult {
  const { enterThreshold = 0.22 } = options;
  const [isActive, setIsActive] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || isActive || typeof IntersectionObserver === 'undefined') return;
    return observeFirstEntry(el, enterThreshold, () => setIsActive(true));
  }, [ref, enterThreshold, isActive]);

  return { isActive, playCount: isActive ? 1 : 0 };
}
