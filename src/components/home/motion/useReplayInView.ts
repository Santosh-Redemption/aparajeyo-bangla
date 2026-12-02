'use client';

import { useEffect, useRef, useState } from 'react';

interface UseReplayInViewOptions {
  enterThreshold?: number;
  onEnter?: () => void;
  onExit?: () => void;
}

interface UseReplayInViewResult {
  isActive: boolean;
  playCount: number;
}

/**
 * Dual-threshold hysteresis IntersectionObserver hook for bidirectional scroll replay:
 * - Activates (`isActive = true`) when entering from either top or bottom past `enterThreshold`.
 * - Resets (`isActive = false`) ONLY once completely outside the viewport (`intersectionRatio === 0`).
 * - Leaves the band `(0, enterThreshold)` untouched to prevent edge flickering.
 */
export function useReplayInView(
  ref: React.RefObject<Element | null>,
  options: UseReplayInViewOptions = {}
): UseReplayInViewResult {
  const { enterThreshold = 0.22, onEnter, onExit } = options;
  const [isActive, setIsActive] = useState(false);
  const [playCount, setPlayCount] = useState(0);

  const wasActiveRef = useRef(false);
  const onEnterRef = useRef(onEnter);
  const onExitRef = useRef(onExit);

  useEffect(() => {
    onEnterRef.current = onEnter;
    onExitRef.current = onExit;
  }, [onEnter, onExit]);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const clampedThreshold = Math.max(0.05, Math.min(0.95, enterThreshold));

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;

        // Clean Exit Reset: only when completely outside the viewport
        if (!entry.isIntersecting || entry.intersectionRatio <= 0) {
          if (wasActiveRef.current) {
            wasActiveRef.current = false;
            setIsActive(false);
            onExitRef.current?.();
          }
          return;
        }

        // Handle tall stacked sections on smaller viewports where full ratio cannot reach threshold
        const viewportH = window.innerHeight || 800;
        const tallEnough =
          entry.boundingClientRect.height > viewportH * 0.85 &&
          entry.intersectionRect.height >= viewportH * Math.min(clampedThreshold, 0.28);

        if (entry.intersectionRatio >= clampedThreshold || tallEnough) {
          if (!wasActiveRef.current) {
            wasActiveRef.current = true;
            setIsActive(true);
            setPlayCount((c) => c + 1);
            onEnterRef.current?.();
          }
        }
      },
      {
        threshold: [0, clampedThreshold],
      }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, enterThreshold]);

  return { isActive, playCount };
}
