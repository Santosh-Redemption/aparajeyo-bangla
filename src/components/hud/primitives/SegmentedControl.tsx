'use client';

import React, { useRef } from 'react';
import { cn } from '@/lib/utils';
import { PRESS_CLASS } from './press';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  activeClassName?: string;
  testId?: string;
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  'aria-label': string;
  className?: string;
  compact?: boolean;
  fullWidth?: boolean;
  'data-testid'?: string;
}

/**
 * Pure keyboard navigation helper for WAI-ARIA radiogroup (Arrow keys, Home, End).
 * Returns the next option index or `null` if the key is not handled.
 */
export function nextSegmentedIndex(
  currentIndex: number,
  key: string,
  count: number
): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (currentIndex + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (currentIndex - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/** Roving tabindex helper: selected radio receives 0, others -1. */
export function getSegmentedTabIndex(isSelected: boolean): 0 | -1 {
  return isSelected ? 0 : -1;
}

/**
 * Accessible segmented control built as a WAI-ARIA radiogroup with arrow-key
 * navigation and roving tabindex.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  'aria-label': ariaLabel,
  className,
  compact = false,
  fullWidth = false,
  'data-testid': testId,
}: SegmentedControlProps<T>) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLButtonElement>) => {
    const nextIdx = nextSegmentedIndex(index, e.key, options.length);
    if (nextIdx === null) return;
    e.preventDefault();
    const nextOption = options[nextIdx];
    if (!nextOption) return;
    onChange(nextOption.value);
    buttonRefs.current[nextIdx]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      data-testid={testId}
      className={cn(
        'items-center gap-1 p-1 border',
        fullWidth ? 'flex w-full' : 'inline-flex',
        className
      )}
      style={{
        backgroundColor: 'var(--hud-bg)',
        borderColor: 'var(--hud-border)',
        boxShadow: 'var(--hud-shadow)',
        backdropFilter: 'blur(var(--hud-blur))',
        WebkitBackdropFilter: 'blur(var(--hud-blur))',
        borderRadius: 'var(--radius-hud-container)',
      }}
    >
      {options.map((opt, idx) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={compact ? opt.label : undefined}
            data-testid={opt.testId}
            tabIndex={getSegmentedTabIndex(selected)}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleKeyDown(idx, e)}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-[var(--radius-hud-control)]',
              fullWidth ? 'flex-1 min-w-0 px-2.5' : 'px-2.5 sm:px-3.5',
              'text-sm font-semibold whitespace-nowrap cursor-pointer select-none',
              PRESS_CLASS,
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]',
              selected
                ? opt.activeClassName ?? 'bg-[var(--hud-text)] text-[var(--bg-primary)]'
                : 'text-[var(--hud-text-muted)] hover:text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8'
            )}
          >
            {opt.icon}
            {!compact && <span>{opt.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
