import { useEffect, useLayoutEffect, type RefObject } from 'react';
import { drawerExitDirection, useExitGhost } from '@/hooks/useExitGhost';
import { cn } from '@/lib/utils';

/**
 * Shared visual shell for the news, alert and developing-event drawers (ADR 0004).
 *
 * The three drawers look like one family but stay outside `MapPanel`: they have no detents and no
 * drag handle. Surfaces are solid with no `backdrop-filter`, so nothing blurs or ghosts the MapLibre
 * canvas (PRD decision 23). Heights follow the real viewport (`dvh`): news and alert use 78dvh on
 * mobile, the event drawer 68dvh so its stepper stays visible above it (PRD decision 24).
 *
 * Drawers slide in from the edge they dock to. This is a transition from a starting style, not a
 * keyframe animation, so it can turn around halfway. The motion tokens are 0ms under reduced motion.
 * Closing slides them back out on an inert ghost copy (`useExitGhost`), skipped under reduced motion.
 */

export type DrawerMobileHeight = 'tall' | 'short';

/** Dimmed, unblurred backdrop behind a mobile drawer. */
export const DRAWER_BACKDROP_CLASS =
  'fixed inset-0 z-40 bg-slate-950/40 transition-opacity duration-[var(--motion-base)] ease-[var(--motion-ease)] starting:opacity-0 md:hidden';

export function drawerShellClass({
  isDark,
  mobileHeight,
}: {
  isDark: boolean;
  mobileHeight: DrawerMobileHeight;
}): string {
  return cn(
    'fixed z-40 flex flex-col overflow-hidden border shadow-2xl focus:outline-none',
    isDark
      ? 'bg-slate-950 border-slate-800 text-slate-100'
      : 'bg-white border-slate-200 text-slate-900',
    // Desktop and tablet: a column docked on the right, under the top bar
    'md:top-[var(--panel-top-offset,68px)] md:right-[max(1rem,env(safe-area-inset-right,0px))] md:bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] md:w-[360px] lg:w-[400px] md:rounded-[var(--radius-hud-container)]',
    // Mobile: a bottom sheet that clears the home indicator and landscape notches
    'max-md:inset-x-0 max-md:bottom-0 max-md:w-full max-md:rounded-t-[20px] max-md:border-b-0',
    'max-md:pb-[env(safe-area-inset-bottom,0px)] max-md:pl-[env(safe-area-inset-left,0px)] max-md:pr-[env(safe-area-inset-right,0px)]',
    'transition-transform duration-[var(--motion-base)] ease-[var(--motion-ease)]',
    'max-md:starting:translate-y-full md:starting:translate-x-[calc(100%+1rem)]',
    mobileHeight === 'tall' ? 'max-md:h-[78dvh]' : 'max-md:h-[68dvh]'
  );
}

export function drawerHeaderClass(isDark: boolean): string {
  return cn('shrink-0 border-b px-5 py-4', isDark ? 'border-slate-800' : 'border-slate-200');
}

/**
 * Header action rows pull 10px into the header padding, so 44px buttons keep their icons on the
 * padding line.
 */
export const DRAWER_HEADER_ACTIONS_CLASS = '-mr-2.5 -mt-2.5 flex shrink-0 items-center gap-1';

/** A true 44×44px close button. */
export function drawerCloseButtonClass(isDark: boolean): string {
  return cn(
    'inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-colors duration-[var(--motion-fast)]',
    'focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]',
    isDark
      ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
      : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
  );
}

/**
 * Moves focus into the drawer when it opens (the drawer sets `tabIndex={-1}`), so a chat link or
 * deep link that opens it never leaves focus on the body. Focus already inside is left alone.
 */
export function useDrawerFocusOnOpen(ref: RefObject<HTMLElement | null>, isOpen: boolean): void {
  useEffect(() => {
    if (!isOpen) return;
    const raf = window.requestAnimationFrame(() => {
      const el = ref.current;
      if (!el || el.contains(document.activeElement)) return;
      el.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [ref, isOpen]);
}

/**
 * Returns focus to the element that had it before the drawer opened. Falls back to the search input
 * when that element is gone or hidden (or was the map canvas or the page body, as after a pin
 * click or a chat link). Focus the user has already moved elsewhere is left alone.
 */
export function useDrawerFocusReturn(ref: RefObject<HTMLElement | null>, isOpen: boolean): void {
  // A layout effect runs before `useDrawerFocusOnOpen`'s frame, so it sees the true opener.
  useLayoutEffect(() => {
    if (!isOpen) return;
    const active = document.activeElement as HTMLElement | null;
    const opener =
      active && active !== document.body && !active.classList.contains('maplibregl-canvas')
        ? active
        : null;
    const drawer = ref.current;
    return () => {
      const now = document.activeElement;
      const focusIsFree = !now || now === document.body || Boolean(drawer?.contains(now));
      if (!focusIsFree) return;
      if (opener && opener.isConnected && !drawer?.contains(opener) && opener.offsetParent !== null) {
        opener.focus({ preventScroll: true });
        return;
      }
      document
        .querySelector<HTMLElement>('[data-testid="search-input"]')
        ?.focus({ preventScroll: true });
    };
  }, [ref, isOpen]);
}

/**
 * Everything a drawer does around opening and closing: focus in on open, focus back and an exit
 * slide on close. Call it before any early return.
 */
export function useDrawerLifecycle(
  owner: string,
  drawerRef: RefObject<HTMLElement | null>,
  backdropRef: RefObject<HTMLElement | null> | null,
  isOpen: boolean
): void {
  useDrawerFocusOnOpen(drawerRef, isOpen);
  useDrawerFocusReturn(drawerRef, isOpen);
  useExitGhost(owner, backdropRef ? [drawerRef, backdropRef] : [drawerRef], isOpen, drawerExitDirection);
}
