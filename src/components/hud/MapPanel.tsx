'use client';

import React, { useEffect, useRef } from 'react';
import {
  effectiveSheetDetent,
  isSheetExpandAction,
  nextSheetDetent,
  sheetHeightDvh,
  snapDetentFromDrag,
} from '@/lib/mapSheet';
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

/** Share of the pointer's movement the sheet follows past its tallest detent. */
const OVERPULL = 0.2;

interface SheetDrag {
  pointerId: number;
  startY: number;
  /** How much of the sheet showed, in px, when the drag began. */
  startVisible: number;
  /** Below this height the sheet slides down instead of shrinking, so its header is not squeezed. */
  minHeight: number;
  maxHeight: number;
}

/**
 * Puts the sheet's top edge under the pointer. Writes the styles directly: a React render for each
 * move would drop frames. Past the tallest detent the sheet resists.
 */
function moveSheet(el: HTMLElement, drag: SheetDrag, clientY: number) {
  const wanted = Math.max(0, drag.startVisible + drag.startY - clientY);
  const visible =
    wanted > drag.maxHeight ? drag.maxHeight + (wanted - drag.maxHeight) * OVERPULL : wanted;
  const height = Math.max(visible, drag.minHeight);
  el.style.transition = 'none';
  el.style.height = `${height}px`;
  el.style.transform = height > visible ? `translateY(${height - visible}px)` : '';
}

export interface MapPanelProps {
  open: boolean;
  /** Unique key identifying the active selection (e.g. `district:dhaka` or `place:123`). */
  selectionKey: string | null;
  headingId: string;
  onClose: () => void;
  isMobile: boolean;
  isDesktopWide: boolean;
  isShortViewport: boolean;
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
  'data-testid'?: string;
  children: React.ReactNode;
}

/**
 * Responsive Map UI v2 panel container (Chunk 12 / SPEC.md §2.3, §2.10):
 * - Desktop (`>=768px`): non-modal column docked on the right, under search (`400px` at `>=1024px`, `360px` at `768–1023px`).
 * - Mobile (`<768px`): bottom sheet with `peek` (30dvh), `half` (60dvh), `full` (92dvh, capped at `half` when height `<500px`).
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
  isShortViewport,
  detent,
  onDetentChange,
  topOffsetPx,
  minimizedWidthPx,
  onModalChange,
  'data-testid': testId,
  children,
}: MapPanelProps) {
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const panelMinimized = useMapStore((s) => Boolean(s.panel.minimized));
  const isDark = theme === 'dark';

  const panelRef = useRef<HTMLElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  // Pointer drag state for mobile sheet handle
  const dragRef = useRef<SheetDrag | null>(null);
  const draggedRef = useRef(false);

  const effectiveDetent = effectiveSheetDetent(detent, isShortViewport);
  const sheetHeight = panelMinimized ? 'auto' : `${sheetHeightDvh(detent, isShortViewport)}dvh`;
  const isFullModal = open && isMobile && effectiveDetent === 'full';
  const expandAction = isSheetExpandAction(detent, isShortViewport);

  // A rotation to the desktop column removes the handle mid-drag, so no pointerup will clean up
  useEffect(() => {
    const el = panelRef.current;
    return () => {
      dragRef.current = null;
      if (!el) return;
      el.style.transition = '';
      el.style.transform = '';
    };
  }, [open, isMobile]);

  // Notify parent when full-height modal state changes (for `inert` background)
  useEffect(() => {
    onModalChange?.(isFullModal);
    return () => {
      if (isFullModal) onModalChange?.(false);
    };
  }, [isFullModal, onModalChange]);

  // Slide out on close (inert copy, so reopening never waits on it); skipped under reduced motion
  useExitGhost('panel', [panelRef], open, drawerExitDirection);

  // Focus heading on open / selection change; restore focus to opener (or search) on close
  useEffect(() => {
    if (open) {
      if (!wasOpenRef.current) {
        const active = document.activeElement as HTMLElement | null;
        if (
          active &&
          active !== document.body &&
          !active.classList.contains('maplibregl-canvas')
        ) {
          openerRef.current = active;
        } else {
          openerRef.current = null;
        }
        wasOpenRef.current = true;
      }

      const raf = window.requestAnimationFrame(() => {
        const heading = document.getElementById(headingId);
        if (heading) {
          heading.focus({ preventScroll: true });
        } else {
          panelRef.current?.focus({ preventScroll: true });
        }
      });
      return () => window.cancelAnimationFrame(raf);
    }

    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      const opener = openerRef.current;
      openerRef.current = null;

      if (opener && opener.isConnected && opener.offsetParent !== null) {
        opener.focus({ preventScroll: true });
      } else {
        const searchInput = document.querySelector<HTMLElement>(
          '[data-testid="search-input"]'
        );
        searchInput?.focus({ preventScroll: true });
      }
    }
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

  /** Hands the sheet back to CSS, which settles it on its detent from wherever it is now. */
  const releaseSheet = () => {
    dragRef.current = null;
    const el = panelRef.current;
    if (!el) return;
    el.style.transition = '';
    el.style.transform = '';
    el.style.height = sheetHeight;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const el = panelRef.current;
    if (!el || !e.isPrimary || e.button !== 0) return;
    // What shows now, which is between two detents when the sheet is caught while it settles
    const translateY = new DOMMatrixReadOnly(getComputedStyle(el).transform).m42;
    const visible = el.getBoundingClientRect().height - translateY;
    const detentPx = (target: PanelDetent) =>
      (window.innerHeight * sheetHeightDvh(target, isShortViewport)) / 100;
    const maxHeight = detentPx('full');
    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      // Undoes the resistance, so catching an over-pulled sheet does not make it jump
      startVisible:
        visible > maxHeight ? maxHeight + (visible - maxHeight) / OVERPULL : visible,
      minHeight: panelMinimized ? visible : detentPx('peek'),
      maxHeight,
    };
    draggedRef.current = false;
    moveSheet(el, dragRef.current, e.clientY);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without pointer capture
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!panelRef.current || drag?.pointerId !== e.pointerId) return;
    if (Math.abs(e.clientY - drag.startY) > 8) {
      draggedRef.current = true;
    }
    moveSheet(panelRef.current, drag, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (drag?.pointerId !== e.pointerId) return;
    releaseSheet();

    if (draggedRef.current) {
      const snapped = snapDetentFromDrag(detent, e.clientY - drag.startY, isShortViewport);
      if (snapped === 'close') {
        onClose();
      } else {
        onDetentChange(snapped);
      }
    }
  };

  // The browser took the gesture over, so its coordinates say nothing about where to settle
  const handlePointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId !== e.pointerId) return;
    draggedRef.current = false;
    releaseSheet();
  };

  const handleDetentButtonClick = () => {
    if (draggedRef.current) {
      draggedRef.current = false;
      return;
    }
    onDetentChange(nextSheetDetent(detent, isShortViewport));
  };

  const desktopWidth = panelMinimized
    ? Math.max(MINIMIZED_MIN_WIDTH_PX, minimizedWidthPx)
    : isDesktopWide
      ? 400
      : 360;

  const isDistrictCard = testId === 'district-drawer';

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
        data-detent={isMobile ? effectiveDetent : 'column'}
        data-minimized={panelMinimized ? 'true' : 'false'}
        role={isFullModal ? 'dialog' : 'complementary'}
        aria-modal={isFullModal ? 'true' : undefined}
        aria-labelledby={headingId}
        tabIndex={-1}
        className={cn(
          'pointer-events-auto fixed z-40 flex flex-col focus:outline-none',
          // The minimized bar's buttons respond past its edges, so nothing may clip them
          isMobile || !panelMinimized ? 'overflow-hidden' : 'overflow-visible',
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
            ? 'inset-x-0 bottom-0 rounded-t-[22px] border-b-0 transition-[height,transform] duration-[var(--motion-base)] ease-[var(--motion-ease)]'
            : panelMinimized
              ? 'rounded-xl md:rounded-[10px]'
              : 'rounded-[20px]'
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
                ...(panelMinimized
                  ? {}
                  : { bottom: 'calc(16px + env(safe-area-inset-bottom, 0px))' }),
                width: `${desktopWidth}px`,
              }),
        }}
      >
        {/* Mobile non-drag accessible detent handle button (WCAG 2.5.7) + pointer drag */}
        {isMobile && (
          <div
            className="flex shrink-0 items-center justify-center border-b"
            style={{ borderColor: 'var(--hud-border)' }}
          >
            <button
              type="button"
              data-testid="sheet-detent-handle"
              aria-label={
                expandAction
                  ? t('panel.sheet.expand', language)
                  : t('panel.sheet.collapse', language)
              }
              onClick={handleDetentButtonClick}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
              className="flex h-11 w-full items-center justify-center touch-none cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--map-brand)]"
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-10 rounded-full bg-slate-400/70 dark:bg-slate-600"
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
