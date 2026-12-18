'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  effectiveSheetDetent,
  isSheetExpandAction,
  nextSheetDetent,
  sheetHeightDvh,
  snapDetentFromDrag,
} from '@/lib/mapSheet';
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
  const dragStartYRef = useRef<number | null>(null);
  const draggedRef = useRef(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);

  const effectiveDetent = effectiveSheetDetent(detent, isShortViewport);
  const heightDvh = sheetHeightDvh(detent, isShortViewport);
  const isFullModal = open && isMobile && effectiveDetent === 'full';
  const expandAction = isSheetExpandAction(detent, isShortViewport);

  // Notify parent when full-height modal state changes (for `inert` background)
  useEffect(() => {
    onModalChange?.(isFullModal);
    return () => {
      if (isFullModal) onModalChange?.(false);
    };
  }, [isFullModal, onModalChange]);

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

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragStartYRef.current = e.clientY;
    draggedRef.current = false;
    setDragOffsetY(0);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without pointer capture
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragStartYRef.current === null) return;
    const delta = e.clientY - dragStartYRef.current;
    if (Math.abs(delta) > 8) {
      draggedRef.current = true;
    }
    if (draggedRef.current) {
      // Clamp visual rubber-band offset so sheet stays anchored smoothly
      setDragOffsetY(Math.max(-120, Math.min(180, delta)));
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragStartYRef.current === null) return;
    const delta = e.clientY - dragStartYRef.current;
    dragStartYRef.current = null;
    setDragOffsetY(0);

    if (draggedRef.current) {
      const snapped = snapDetentFromDrag(detent, delta, isShortViewport);
      if (snapped === 'close') {
        onClose();
      } else {
        onDetentChange(snapped);
      }
    }
  };

  const handleDetentButtonClick = () => {
    if (draggedRef.current) {
      draggedRef.current = false;
      return;
    }
    onDetentChange(nextSheetDetent(detent, isShortViewport));
  };

  const desktopWidth = isDesktopWide ? 400 : 360;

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
          'pointer-events-auto fixed z-40 flex flex-col overflow-hidden border focus:outline-none',
          // Solid, with no backdrop blur over the map canvas (PRD decision 23)
          isDark ? 'bg-slate-950 text-slate-100' : 'bg-white text-slate-900',
          isMobile
            ? 'inset-x-0 bottom-0 rounded-t-[20px] border-b-0 transition-[height] duration-[var(--motion-base)] ease-out'
            : 'rounded-[var(--radius-hud-container)]'
        )}
        style={{
          borderColor: 'var(--hud-border)',
          boxShadow: 'var(--hud-shadow)',
          ...(isMobile
            ? {
                height: panelMinimized ? 'auto' : `${heightDvh}dvh`,
                paddingBottom: 'env(safe-area-inset-bottom, 0px)',
                transform:
                  dragOffsetY !== 0 ? `translateY(${dragOffsetY}px)` : undefined,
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
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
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
