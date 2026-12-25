'use client';

import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { isSheetExpandAction, nextSheetDetent } from '@/lib/mapSheet';
import { sheetSnapCss, type SheetKind } from './sheetPhysics';
import { useSheetDrag } from './useSheetDrag';
import { drawerExitDirection, useExitGhost } from '@/hooks/useExitGhost';
import { t } from '@/i18n/map';
import { useMapStore, type PanelDetent } from '@/store/useMapStore';
import { cn } from '@/lib/utils';

// Candidates only: anything with `tabIndex < 0` (such as unselected tabs) is filtered out below.
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]';

/** True when `b` comes after `a` in document order. */
function follows(a: Node, b: Node): boolean {
  return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

/** Room for a short name and both buttons when the app controls above are narrower (no bell). */
const MINIMIZED_MIN_WIDTH_PX = 180;

export interface MapPanelProps {
  open: boolean;
  /** Unique key identifying the active selection (e.g. `district:dhaka` or `place:123`). */
  selectionKey: string | null;
  headingId: string;
  onClose: () => void;
  isMobile: boolean;
  isDesktopWide: boolean;
  detent: PanelDetent;
  onDetentChange: (detent: PanelDetent) => void;
  /** Top offset in px on desktop so the panel docks cleanly below search/filters/banner. */
  topOffsetPx: number;
  /**
   * Width of the app controls above the desktop column. The minimized bar takes the same width, so
   * the two line up and a long district name truncates instead of widening the bar.
   */
  minimizedWidthPx: number;
  /** Notifies parent when the mobile sheet enters/exits full-height modal mode (`inert` bg). */
  onModalChange?: (isModal: boolean) => void;
  /** Optional explicit accessible name (overrides `aria-labelledby={headingId}`). */
  ariaLabel?: string;
  'data-testid'?: string;
  children: React.ReactNode;
}

/**
 * Responsive Map UI v2 panel container (Chunk 12 / SPEC.md §2.3, §2.10):
 * - Desktop (`>=768px`): non-modal column docked on the right, under search (`400px` at `>=1024px`, `360px` at `768–1023px`).
 * - Mobile (`<768px`): bottom sheet with `minimized` / `peek` (district: fixed px; place: floored 30dvh), `half` (50dvh), `full` (92dvh).
 *   Handle is both draggable and a WCAG 2.5.7 button ("Expand"/"Collapse"). `full` is modal with focus trap and inert background.
 * - Moves focus to panel heading (`tabIndex=-1`) on open and restores focus to opener (or search input) on close.
 */
export default function MapPanel({
  open,
  selectionKey,
  headingId,
  onClose,
  isMobile,
  isDesktopWide,
  detent,
  onDetentChange,
  topOffsetPx,
  minimizedWidthPx,
  onModalChange,
  ariaLabel,
  'data-testid': testId,
  children,
}: MapPanelProps) {
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const panelMinimized = useMapStore((s) => Boolean(s.panel.minimized));
  const isDark = theme === 'dark';

  const panelRef = useRef<HTMLElement>(null);
  const isMobileRef = useRef(isMobile);

  useLayoutEffect(() => {
    isMobileRef.current = isMobile;
  }, [isMobile]);

  const isDistrictCard = testId === 'district-drawer';
  const isMinimized = isDistrictCard && panelMinimized;
  const sheetKind: SheetKind = isDistrictCard
    ? 'district'
    : testId === 'place-panel'
      ? 'place'
      : 'story';
  const sheetHeight = sheetSnapCss(isMinimized ? 'minimized' : detent, sheetKind);
  const isFullModal = open && isMobile && !isMinimized && detent === 'full';
  const expandAction = isSheetExpandAction(detent);

  useSheetDrag(panelRef, {
    open,
    isMobile,
    detent,
    kind: sheetKind,
    onDetentChange,
    onClose,
  });

  // Notify parent when full-height modal state changes (for `inert` background)
  useEffect(() => {
    onModalChange?.(isFullModal);
    return () => {
      if (isFullModal) onModalChange?.(false);
    };
  }, [isFullModal, onModalChange]);

  // Slide out on close (inert copy, so reopening never waits on it); skipped under reduced motion
  useExitGhost('panel', [panelRef], open, drawerExitDirection);

  // Capture the real opener before the heading focus effect runs; restore on close if focus is free.
  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const opener =
      active &&
      active !== document.body &&
      !active.classList.contains('maplibregl-canvas') &&
      !panel?.contains(active)
        ? active
        : null;
    const openerTestId = opener?.dataset.testid ?? null;
    return () => {
      const now = document.activeElement;
      const focusIsFree = !now || now === document.body || Boolean(panel?.contains(now));
      if (!focusIsFree) return;

      const isEligibleOpener = (el: HTMLElement | null): el is HTMLElement =>
        Boolean(
          el &&
            el.isConnected &&
            !panel?.contains(el) &&
            el.offsetParent !== null &&
            !(isMobileRef.current && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA'))
        );

      const focusTarget = (el: HTMLElement) => {
        if (el.dataset.testid === 'search-input') {
          el.dataset.suppressSearchOpen = '1';
          try {
            el.focus({ preventScroll: true });
          } finally {
            delete el.dataset.suppressSearchOpen;
          }
          return;
        }
        el.focus({ preventScroll: true });
      };

      const queryOpenerByTestId = () =>
        openerTestId
          ? document.querySelector<HTMLElement>(`[data-testid="${openerTestId}"]`)
          : null;

      const requery = queryOpenerByTestId();
      let target: HTMLElement | null = isEligibleOpener(opener)
        ? opener
        : isEligibleOpener(requery)
          ? requery
          : null;

      if (!target && openerTestId) {
        // Mobile controls (including developing-menu-toggle) unmount at full detent and remount on
        // close; re-query once on the next frame before falling back (desktop -> search-input).
        window.requestAnimationFrame(() => {
          const cur = document.activeElement;
          const stillFree = !cur || cur === document.body || Boolean(panel?.contains(cur));
          if (!stillFree) return;
          const remounted = queryOpenerByTestId();
          if (isEligibleOpener(remounted) && !remounted.closest('[inert]')) {
            focusTarget(remounted);
            return;
          }
          if (!isMobileRef.current) {
            const search = document.querySelector<HTMLElement>('[data-testid="search-input"]');
            if (search && search.offsetParent !== null && !search.closest('[inert]')) {
              focusTarget(search);
            }
          }
        });
        return;
      }

      if (!target && !isMobileRef.current) {
        target = document.querySelector<HTMLElement>('[data-testid="search-input"]');
      }
      if (!target) return;

      // When closing a full-height modal sheet, `onModalChange(false)` clears `[inert]` in a
      // passive `useEffect` after this layout cleanup; defer focus one frame until inert clears.
      if (target.closest('[inert]')) {
        const deferred = target;
        window.requestAnimationFrame(() => {
          const cur = document.activeElement;
          const stillFree = !cur || cur === document.body || Boolean(panel?.contains(cur));
          if (!stillFree) return;
          if (
            !deferred.isConnected ||
            deferred.offsetParent === null ||
            deferred.closest('[inert]')
          ) {
            return;
          }
          focusTarget(deferred);
        });
        return;
      }
      focusTarget(target);
    };
  }, [open]);

  // Focus heading on open / selection change (leaving focus already inside the panel alone)
  useEffect(() => {
    if (!open) return;

    const raf = window.requestAnimationFrame(() => {
      const container = panelRef.current;
      if (container && container.contains(document.activeElement)) return;
      const heading = document.getElementById(headingId);
      if (heading) {
        heading.focus({ preventScroll: true });
      } else {
        container?.focus({ preventScroll: true });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, selectionKey, headingId]);

  // Focus trap when mobile sheet is at full-height modal detent
  useEffect(() => {
    if (!isFullModal) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const container = panelRef.current;
      if (!container) return;
      const focusables = Array.from(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter((el) => el.tabIndex >= 0 && el.offsetParent !== null);
      // Nothing to tab to: keep focus on the sheet rather than let Tab leave it
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      const inside = active !== null && container.contains(active);

      // Wrap when no tabbable element lies ahead of focus (or behind it, for Shift+Tab). Focus may
      // sit on an element outside the list, such as the heading, so compare document order.
      if (e.shiftKey) {
        if (!inside || active === first || !follows(first, active)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (!inside || active === last || !follows(active, last)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullModal]);

  if (!open) return null;

  const desktopWidth = isMinimized
    ? Math.max(MINIMIZED_MIN_WIDTH_PX, minimizedWidthPx)
    : isDesktopWide
      ? 400
      : 360;

  // Minimized and peek read as one card: no rule under the handle
  const isCompactSheet = isMinimized || detent === 'peek';

  return (
    <>
      {/* Modal backdrop ONLY for mobile full-height sheet */}
      {isFullModal && (
        <div
          data-testid="sheet-modal-backdrop"
          className="pointer-events-auto fixed inset-0 z-[39] bg-slate-950/40"
          onClick={() => onDetentChange('half')}
          aria-hidden="true"
        />
      )}

      <aside
        ref={panelRef}
        data-hud-zone="panel"
        data-testid={testId}
        data-panel-mode={isMobile ? 'sheet' : 'column'}
        data-detent={isMobile ? detent : 'column'}
        data-minimized={isMinimized ? 'true' : 'false'}
        role={isFullModal ? 'dialog' : 'complementary'}
        aria-modal={isFullModal ? 'true' : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabel ? undefined : headingId}
        tabIndex={-1}
        className={cn(
          'pointer-events-auto fixed z-40 flex flex-col focus:outline-none',
          // Every drawer body inside: reaching its end must not scroll the page behind
          '[&_.overflow-y-auto]:overscroll-contain',
          // The minimized bar's buttons respond past its edges, so nothing may clip them
          isMobile || !isMinimized ? 'overflow-hidden' : 'overflow-visible',
          // Neo-brutalist collector-card frame for District Cards; calm editorial shell for Place Cards
          isDistrictCard
            ? isDark
              ? 'border-2 border-slate-200/80 bg-[#121722] text-slate-100 shadow-[4px_4px_0px_#000000]'
              : 'border-2 border-[#111827] bg-[#FFFDF7] text-[#111827] shadow-[4px_4px_0px_#111827]'
            : cn(
                'border',
                isDark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900'
              ),
          isMobile
            ? cn(
                'inset-x-0 bottom-0 rounded-t-[22px] border-b-0',
                'transition-[height,transform,translate] duration-[320ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
                'starting:translate-y-full',
                'data-[sheet-dragging]:!h-[var(--sheet-drag-h)] data-[sheet-dragging]:transition-none',
                'max-h-[calc(100dvh-env(safe-area-inset-top,0px)-8px)]',
                // Header zones drag the sheet; the tab strip still pans sideways
                '[&_[data-sheet-drag]]:touch-none [&_[data-sheet-drag]_[role=tablist]]:touch-pan-x'
              )
            : cn(
                'transition-transform duration-[var(--motion-base)] ease-[var(--motion-ease)] starting:translate-x-[calc(100%+1rem)] motion-reduce:transition-none',
                isMinimized ? 'rounded-xl md:rounded-[10px]' : 'rounded-[20px]'
              )
        )}
        style={{
          ...(!isDistrictCard
            ? {
                borderColor: 'var(--hud-border)',
                boxShadow: 'var(--hud-shadow)',
              }
            : {}),
          ...(isMobile
            ? {
                height: sheetHeight,
                paddingBottom: 'env(safe-area-inset-bottom, 0px)',
              }
            : {
                right: 'max(16px, env(safe-area-inset-right, 0px))',
                top: `${topOffsetPx}px`,
                ...(isMinimized
                  ? {}
                  : { bottom: 'calc(16px + env(safe-area-inset-bottom, 0px))' }),
                width: `${desktopWidth}px`,
              }),
        }}
      >
        {/* Mobile non-drag accessible detent handle button (WCAG 2.5.7) + pointer drag */}
        {isMobile && (
          <div
            data-sheet-drag="handle"
            className={cn('flex shrink-0 items-center justify-center', !isCompactSheet && 'border-b')}
            style={{ borderColor: 'var(--hud-border)' }}
          >
            <button
              type="button"
              data-testid="sheet-detent-handle"
              aria-label={
                expandAction || isMinimized
                  ? t('panel.sheet.expand', language)
                  : t('panel.sheet.collapse', language)
              }
              onClick={() => {
                // From the name-only strip the first step up is the normal peek
                if (isMinimized) {
                  onDetentChange('peek');
                  useMapStore.getState().setPanelMinimized(false);
                  return;
                }
                onDetentChange(nextSheetDetent(detent));
              }}
              className="flex h-6 w-full items-center justify-center touch-none cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--map-brand)]"
            >
              <span
                aria-hidden="true"
                className="h-1 w-9 rounded-full bg-slate-400/70 dark:bg-slate-600"
              />
            </button>
          </div>
        )}

        {/* Inner content wrapper with WCAG 2.4.11 scroll padding */}
        <div className="flex min-h-0 flex-1 flex-col scroll-py-4">
          {children}
        </div>
      </aside>
    </>
  );
}
