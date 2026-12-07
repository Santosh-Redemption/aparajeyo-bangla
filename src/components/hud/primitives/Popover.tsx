'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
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

  // Move focus in on open; return focus to trigger when closed
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      const panel = panelRef.current;
      if (panel) {
        const firstFocusable = panel.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        (firstFocusable ?? panel).focus();
      }
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      triggerRef.current?.focus();
    }
  }, [open]);

  // Escape & outside pointerdown dismissal
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isPopoverDismissKey(e.key)) {
        e.stopPropagation();
        setOpen(false);
      }
    };

    const onPointerDown = (e: MouseEvent | PointerEvent) => {
      if (isOutsideElement(rootRef.current, e.target as Node | null)) {
        setOpen(false);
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
  });

  return (
    <div ref={rootRef} className="relative inline-flex">
      {trigger({
        ref: triggerRef,
        'aria-haspopup': 'dialog',
        'aria-expanded': open,
        'aria-controls': panelId,
        onClick: () => setOpen(!open),
      })}

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={ariaLabel}
          tabIndex={-1}
          className={cn(
            'absolute z-[var(--z-popover)] focus:outline-none',
            POSITION_CLASSES[side][align]
          )}
        >
          <HudSurface className={cn('p-2 min-w-[200px]', className)}>
            {children}
          </HudSurface>
        </div>
      )}
    </div>
  );
}
