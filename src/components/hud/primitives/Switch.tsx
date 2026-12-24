'use client';

import React, { forwardRef } from 'react';
import { cn } from '@/lib/utils';
import { PRESS_CLASS } from './press';

export interface SwitchProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'role'> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label?: React.ReactNode;
}

/** Pure keyboard helper: Space and Enter toggle a WAI-ARIA switch. */
export function shouldToggleSwitchKey(key: string): boolean {
  return key === ' ' || key === 'Spacebar' || key === 'Enter';
}

/**
 * Accessible WAI-ARIA switch (`role="switch"`, `aria-checked`) with 44px hit height
 * and Space/Enter keyboard support.
 */
export const Switch = forwardRef<HTMLButtonElement, SwitchProps>(function Switch(
  { checked, onCheckedChange, label, className, disabled, ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      onKeyDown={(e) => {
        if (shouldToggleSwitchKey(e.key)) {
          e.preventDefault();
          onCheckedChange(!checked);
        }
      }}
      className={cn(
        'inline-flex items-center justify-between gap-3 min-h-[44px] px-2 rounded-[var(--radius-hud-control)]',
        'text-sm font-medium text-[var(--hud-text)] cursor-pointer select-none',
        PRESS_CLASS,
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]',
        'disabled:opacity-40 disabled:cursor-not-allowed',
        className
      )}
      {...rest}
    >
      {label && <span className="flex items-center gap-2 min-w-0">{label}</span>}
      <span
        aria-hidden="true"
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-[var(--motion-fast)]',
          checked
            ? 'bg-[var(--map-brand)] border-[var(--map-brand)]'
            : 'bg-slate-300 dark:bg-slate-700 border-transparent'
        )}
      >
        <span
          className={cn(
            'inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-[var(--motion-fast)]',
            checked ? 'translate-x-5' : 'translate-x-0.5'
          )}
        />
      </span>
    </button>
  );
});
