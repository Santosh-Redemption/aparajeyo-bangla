'use client';

import React from 'react';
import { cn } from '@/lib/utils';

/** Chip-sized button used by the filter rows inside the phone Layers popover. */
export const COMPACT_CHIP_CLASS =
  'inline-flex min-h-9 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]';

/** A checkbox drawn as a chip: the box is visually hidden, so the whole label wraps and toggles. */
export default function FilterChip({
  testId,
  checked,
  onChange,
  color,
  children,
}: {
  testId: string;
  checked: boolean;
  onChange: () => void;
  /** Lens colour that marks a checked chip. */
  color: string;
  children: React.ReactNode;
}) {
  return (
    <label
      className={cn(
        COMPACT_CHIP_CLASS,
        'relative text-[var(--hud-text)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--map-brand)]',
        !checked && 'border-[var(--hud-border)]'
      )}
      style={
        checked
          ? { borderColor: color, backgroundColor: `color-mix(in srgb, ${color} 18%, transparent)` }
          : undefined
      }
    >
      <input
        type="checkbox"
        data-testid={testId}
        checked={checked}
        onChange={onChange}
        className="sr-only"
      />
      {checked && <span aria-hidden="true">✓</span>}
      {children}
    </label>
  );
}
