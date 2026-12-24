'use client';

import React, { forwardRef } from 'react';
import { cn } from '@/lib/utils';
import { PRESS_CLASS } from './press';

export interface ChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  pressed?: boolean;
}

/**
 * Filter / action chip: visually 36px tall with a 44px vertical touch target
 * via an invisible expanded hit area, pill radius, aria-pressed, and focus ring.
 */
export const Chip = forwardRef<HTMLButtonElement, ChipProps>(function Chip(
  { pressed, className, type = 'button', children, ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-pressed={pressed}
      className={cn(
        'relative inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-full text-sm font-medium md:h-8 md:rounded-md',
        'shrink-0 border cursor-pointer select-none',
        PRESS_CLASS,
        // Expand vertical hit target from 36px to 44px without inflating visual height. The inset is
        // measured from the padding box, so the 1px border needs 5px a side, not 4px.
        'before:content-[""] before:absolute before:-inset-y-[5px] before:inset-x-0 md:before:-inset-y-[7px]',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]',
        pressed
          ? 'bg-[var(--map-brand)] text-white dark:text-slate-950 border-[var(--map-brand)]'
          : 'bg-[var(--hud-bg)] text-[var(--hud-text)] border-[var(--hud-border)] hover:bg-slate-900/5 dark:hover:bg-white/10',
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
});
