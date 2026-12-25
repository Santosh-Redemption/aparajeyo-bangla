'use client';

import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { HudSurface } from './HudSurface';

export interface PopoverProps {
  /** Controlled open state (optional; falls back to uncontrolled internal state). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Accessible label for the popover dialog surface. */
  'aria-label': string;
  /** Render prop receiving trigger props (ref, aria-expanded, aria-controls, onClick). */
  trigger: (props: {
    ref: React.RefObject<HTMLButtonElement | null>;
    'aria-haspopup': 'dialog';
    'aria-expanded': boolean;
    'aria-controls': string;
    onClick: () => void;
  }) => React.ReactNode;
  children: React.ReactNode;
  align?: 'start' | 'end';
  side?: 'bottom' | 'top' | 'left' | 'right';
  className?: string;
  /** When true, delegates Escape dismissal to a parent keyboard manager (e.g. useMapKeyboard). */
  disableEscapeKey?: boolean;
  /**
   * Renders the panel in `document.body` at `--z-overlay`, so no HUD bar, drawer or sheet can cover
   * it. It stays beside its trigger and inside the viewport, and scrolls when it would not fit.
   */
  portal?: boolean;
  /** With `portal`: centre the panel on the screen rather than beside its trigger. */
  centered?: boolean;
}

export interface PopoverRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Space kept between a portalled popover and its trigger, and the viewport edges. */
const PORTAL_GAP = 8;
const PORTAL_MARGIN = 12;
/** Lowest top edge of a side popover, so the 44px top bar stays readable above it. */
const PORTAL_SIDE_TOP = 64;

/** Pure placement helper: a fixed position beside `trigger` that keeps the panel in the viewport. */
export function placePortalPanel(
  trigger: PopoverRect,
  panel: { width: number; height: number },
  viewport: { width: number; height: number },
  side: NonNullable<PopoverProps['side']>,
  align: NonNullable<PopoverProps['align']>
): { left: number; top: number; maxHeight: number } {
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
  const maxLeft = viewport.width - PORTAL_MARGIN - panel.width;
  if (side === 'left' || side === 'right') {
    const maxHeight = viewport.height - PORTAL_SIDE_TOP - PORTAL_MARGIN;
    const height = Math.min(panel.height, maxHeight);
    const left =
      side === 'right' ? trigger.right + PORTAL_GAP : trigger.left - PORTAL_GAP - panel.width;
    const top = align === 'start' ? trigger.top : trigger.bottom - height;
    return {
      left: clamp(left, PORTAL_MARGIN, maxLeft),
      top: clamp(top, PORTAL_SIDE_TOP, viewport.height - PORTAL_MARGIN - height),
      maxHeight,
    };
  }
  const left = align === 'start' ? trigger.left : trigger.right - panel.width;
  const maxHeight =
    side === 'bottom'
      ? viewport.height - trigger.bottom - PORTAL_GAP - PORTAL_MARGIN
      : trigger.top - PORTAL_GAP - PORTAL_MARGIN;
  return {
    left: clamp(left, PORTAL_MARGIN, Math.max(PORTAL_MARGIN, maxLeft)),
    top:
      side === 'bottom'
        ? trigger.bottom + PORTAL_GAP
        : trigger.top - PORTAL_GAP - Math.min(panel.height, maxHeight),
    maxHeight,
  };
}

/** Pure keyboard helper: returns true when Escape should dismiss an open popover. */
export function isPopoverDismissKey(key: string): boolean {
  return key === 'Escape';
}

/** Pure outside-click helper: returns true when target is outside container. */
export function isOutsideElement<T>(
  container: { contains: (node: T) => boolean } | null,
  target: T
): boolean {
  if (!container) return false;
  return !container.contains(target);
}

const POSITION_CLASSES = {
  bottom: {
    start: 'top-full left-0 mt-2',
    end: 'top-full right-0 mt-2',
  },
  top: {
    start: 'bottom-full left-0 mb-2',
    end: 'bottom-full right-0 mb-2',
  },
  left: {
    start: 'right-full top-0 mr-2',
    end: 'right-full bottom-0 mr-2',
  },
  right: {
    start: 'left-full top-0 ml-2',
    end: 'left-full bottom-0 ml-2',
  },
} as const;

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Anchored accessible Popover: moves focus into content on open, closes on Escape
 * or outside pointerdown, and restores focus to the trigger on close.
 */
export function Popover({
  open: controlledOpen,
  onOpenChange,
  'aria-label': ariaLabel,
  trigger,
  children,
  align = 'end',
  side = 'bottom',
  className,
  disableEscapeKey = false,
  portal = false,
  centered = false,
}: PopoverProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;

  const setOpen = (next: boolean) => {
    if (!isControlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);

  // Keep the portalled panel beside its trigger. Written straight to the element: it follows
  // resizes of the window, the trigger and its own content without re-rendering the children.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const root = rootRef.current;
    if (!open || !portal || centered || !panel || !root) return;
    const place = () => {
      const surface = panel.firstElementChild as HTMLElement;
      const next = placePortalPanel(
        (triggerRef.current ?? root).getBoundingClientRect(),
        { width: surface.offsetWidth, height: surface.scrollHeight + 2 },
        { width: window.innerWidth, height: window.innerHeight },
        side,
        align
      );
      panel.style.left = `${next.left}px`;
      panel.style.top = `${next.top}px`;
      surface.style.maxHeight = `${next.maxHeight}px`;
    };
    place();
    window.addEventListener('resize', place);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    ro?.observe(panel.firstElementChild!);
    ro?.observe(root);
    if (panel.firstElementChild?.firstElementChild) {
      ro?.observe(panel.firstElementChild.firstElementChild);
    }
    return () => {
      window.removeEventListener('resize', place);
      ro?.disconnect();
    };
  }, [open, portal, centered, side, align]);

  const setOpenRef = useRef(setOpen);
  useEffect(() => {
    setOpenRef.current = setOpen;
  });

  // Move focus in on open; return focus to trigger on close only if focus wasn't moved elsewhere
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      const panel = panelRef.current;
      if (panel) {
        const firstFocusable = panel.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        (firstFocusable ?? panel).focus({ preventScroll: true });
      }
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      queueMicrotask(() => {
        const active = document.activeElement;
        if (!active || active === document.body) {
          triggerRef.current?.focus({ preventScroll: true });
        }
      });
    }
  }, [open]);

  // Escape & outside pointerdown dismissal
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isPopoverDismissKey(e.key)) {
        e.stopPropagation();
        setOpenRef.current(false);
      }
    };

    const onPointerDown = (e: MouseEvent | PointerEvent) => {
      const target = e.target as Node | null;
      if (
        isOutsideElement(rootRef.current, target) &&
        (!panelRef.current || isOutsideElement(panelRef.current, target))
      ) {
        setOpenRef.current(false);
      }
    };

    if (!disableEscapeKey) {
      document.addEventListener('keydown', onKeyDown, true);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      if (!disableEscapeKey) {
        document.removeEventListener('keydown', onKeyDown, true);
      }
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, disableEscapeKey]);

  // A portalled panel sits at the end of the document, so Tab past either end closes it, which
  // returns focus to the trigger instead of dropping it outside the page.
  const handlePortalTab = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    const stops = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
    ).filter((el) => el.tabIndex >= 0 && el.offsetParent !== null);
    const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
    if (stops.length > 0 && e.target !== edge && e.target !== e.currentTarget) return;
    if (e.target === e.currentTarget && stops.length > 0 && !e.shiftKey) return;
    e.preventDefault();
    setOpen(false);
  };

  const panel = open && (
    <div
      ref={panelRef}
      id={panelId}
      role="dialog"
      aria-label={ariaLabel}
      tabIndex={-1}
      onKeyDown={portal ? handlePortalTab : undefined}
      className={cn(
        'focus:outline-none',
        portal
          ? cn(
              'pointer-events-auto fixed z-[var(--z-overlay)]',
              centered && 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2'
            )
          : cn('absolute z-[var(--z-popover)]', POSITION_CLASSES[side][align])
      )}
    >
      {/* Solid, with no blur: the list must read the same over any map, bar or panel */}
      <HudSurface
        className={cn('p-2 min-w-[200px]', portal && 'custom-scrollbar overflow-y-auto', className)}
        style={{
          backgroundColor: 'var(--hud-solid)',
          backdropFilter: 'none',
          WebkitBackdropFilter: 'none',
        }}
      >
        {children}
      </HudSurface>
    </div>
  );

  return (
    <div ref={rootRef} className="relative inline-flex">
      {trigger({
        ref: triggerRef,
        'aria-haspopup': 'dialog',
        'aria-expanded': open,
        'aria-controls': panelId,
        onClick: () => setOpen(!open),
      })}

      {portal ? panel && createPortal(panel, document.body) : panel}
    </div>
  );
}
