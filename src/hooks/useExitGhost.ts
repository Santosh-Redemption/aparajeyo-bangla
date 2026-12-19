'use client';

import { useLayoutEffect, type RefObject } from 'react';
import { cancelExitGhosts, playExitGhosts, type ExitDirection } from '@/lib/exitGhost';

/**
 * Plays an exit animation when `isOpen` turns false or the component unmounts while open.
 * Opening cancels any exit still running for the same `owner`, so a quick close then reopen
 * never leaves the panel hidden or a stale copy on screen.
 *
 * `direction` is read when the exit starts, so a rotation between open and close still slides
 * the right way.
 */
export function useExitGhost(
  owner: string,
  refs: readonly RefObject<HTMLElement | null>[],
  isOpen: boolean,
  getDirection: () => ExitDirection
): void {
  // The refs and getter are stable per component; only `isOpen` should re-run the effect.
  /* eslint-disable react-hooks/exhaustive-deps */
  useLayoutEffect(() => {
    if (!isOpen) return;
    cancelExitGhosts(owner);
    const elements = refs.map((r) => r.current);
    return () => {
      playExitGhosts(owner, elements, getDirection());
    };
  }, [isOpen, owner]);
  /* eslint-enable react-hooks/exhaustive-deps */
}

/** `down` below the `md` breakpoint (bottom sheet), otherwise `right` (docked column). */
export function drawerExitDirection(): ExitDirection {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
    ? 'down'
    : 'right';
}
