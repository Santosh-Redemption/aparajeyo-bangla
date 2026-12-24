'use client';

import React, { forwardRef } from 'react';
import { cn } from '@/lib/utils';
import { PRESS_CLASS } from './press';

export interface IconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  /** Required accessible name for icon-only buttons. */
  'aria-label': string;
  /** Optional tooltip text shown only for fine pointers (hover/focus); defaults to aria-label. */
  tooltip?: string;
  /** Placement of the fine-pointer tooltip relative to the button. */
  tooltipSide?: 'left' | 'right' | 'top' | 'bottom' | 'bottom-end';
  /** Highlight active toggle state. */
  active?: boolean;
}

const TOOLTIP_POSITION: Record<NonNullable<IconButtonProps['tooltipSide']>, string> = {
  left: 'right-full top-1/2 -translate-y-1/2 mr-2.5',
  right: 'left-full top-1/2 -translate-y-1/2 ml-2.5',
  top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
  bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
  'bottom-end': 'top-full right-0 mt-2',
};

/**
 * Accessible 44×44px icon button with required aria-label, visible brand focus ring,
 * and fine-pointer-only tooltip (never stuck open on touch devices).
 */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    'aria-label': ariaLabel,
    tooltip,
    tooltipSide = 'left',
    active = false,
    className,
    type = 'button',
    children,
    ...rest
  },
  ref
) {
  const isExpanded = rest['aria-expanded'] === true || rest['aria-expanded'] === 'true';
  const tipText = isExpanded ? undefined : (tooltip ?? ariaLabel);

  return (
    <span className="relative inline-flex group">
      <button
        ref={ref}
        type={type}
        aria-label={ariaLabel}
        className={cn(
          'inline-flex items-center justify-center min-h-[44px] min-w-[44px] h-11 w-11 rounded-[var(--radius-hud-control)]',
          'text-[var(--hud-text)] cursor-pointer select-none',
          PRESS_CLASS,
          'hover:bg-slate-900/8 dark:hover:bg-white/10',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]',
          'disabled:opacity-40 disabled:cursor-not-allowed',
          active && 'bg-[var(--map-brand)]/12 text-[var(--map-brand)]',
          className
        )}
        {...rest}
      >
        {children}
      </button>

      {tipText && (
        <span
          role="tooltip"
          className={cn(
            'hud-tooltip-fine pointer-events-none absolute z-[var(--z-popover)] whitespace-nowrap',
            'rounded-lg border border-slate-700/80 bg-slate-900/95 px-2.5 py-1 text-xs font-medium text-slate-100 shadow-md',
            TOOLTIP_POSITION[tooltipSide]
          )}
        >
          {tipText}
        </span>
      )}
    </span>
  );
});
