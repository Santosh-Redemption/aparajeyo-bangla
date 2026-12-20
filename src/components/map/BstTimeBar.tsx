'use client';

import React from 'react';
import { cn } from '@/lib/utils';

/** Borderless 44px control for the slots (36px from 768px). */
export const TIME_BAR_CONTROL_CLASS = cn(
  'inline-flex h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[var(--radius-hud-control)] px-2.5 md:h-9',
  'text-[13px] font-semibold whitespace-nowrap text-[var(--hud-text)] transition-colors duration-[var(--motion-fast)]',
  'hover:bg-slate-900/6 dark:hover:bg-white/10',
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--map-brand)]'
);

export interface BstTimeBarProps {
  /** Whether any right-side panel/drawer is currently open (hides the bar on mobile). */
  anyRightDrawerOpen: boolean;
  /** Colour of the slider, the pressed reset chip and a scrubbed readout. */
  accent?: string;
  testId?: string;
  /** Optional expandable row above the main scrubber (e.g. News category chips). */
  topSlot?: React.ReactNode;
  /** Left metadata slot (e.g. SSE live status + date picker, or Weather forecast offset badge). */
  leftSlot?: React.ReactNode;
  /** Reset / All-Day / Now button label. */
  resetLabel: string;
  resetTestId?: string;
  /** True when the bar is in its default live/unscrubbed mode. */
  isDefaultMode: boolean;
  onToggleDefaultMode: () => void;
  /** Range slider props. */
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (nextValue: number) => void;
  sliderAriaLabel: string;
  sliderTestId?: string;
  /** Formatted BST time label shown at right of slider (`14:00 BST` or `LIVE`). */
  readoutText: string;
  readoutTestId?: string;
  readoutHighlighted?: boolean;
  /** Optional right-side action slot (e.g. News Topics filter button). */
  rightSlot?: React.ReactNode;
  /** Optional error notice below main controls. */
  errorText?: string | null;
}

/**
 * Shared 24-hour BST Time-Bar primitive used by both `NewsTimeBar` and `WeatherTimeBar`.
 * `MapHudV2` places it in the measured bottom stack, above the dock (docs/map-ux/adr/0001).
 *
 * One solid surface with no inner boxes. Phones get two 44px rows: metadata, then the scrubber. From
 * 768px both sit on one row.
 */
export function BstTimeBar({
  anyRightDrawerOpen,
  accent = 'var(--map-brand)',
  testId,
  topSlot,
  leftSlot,
  resetLabel,
  resetTestId,
  isDefaultMode,
  onToggleDefaultMode,
  min,
  max,
  step,
  value,
  onChange,
  sliderAriaLabel,
  sliderTestId,
  readoutText,
  readoutTestId,
  readoutHighlighted = false,
  rightSlot,
  errorText,
}: BstTimeBarProps) {
  const fill = max > min ? ((value - min) / (max - min)) * 100 : 0;

  return (
    <div
      data-testid={testId}
      className={cn(
        'pointer-events-none flex w-full justify-center',
        anyRightDrawerOpen && 'max-md:hidden'
      )}
    >
      <div
        data-hud-zone="time-bar"
        className="pointer-events-auto flex w-full max-w-[660px] flex-col border border-[var(--hud-border)] bg-[var(--hud-solid)] px-1 text-[var(--hud-text)] shadow-[var(--hud-shadow)] md:px-1.5 md:py-1"
        style={
          {
            borderRadius: 'var(--radius-hud-container)',
            '--bar-accent': accent,
          } as React.CSSProperties
        }
      >
        {topSlot}

        <div className="flex flex-wrap items-center md:gap-1">
          {/* On phones: metadata and the right slot on row 1, the scrubber on row 2. */}
          <div className="flex min-w-0 grow items-center md:grow-0">{leftSlot}</div>

          <div className="flex min-w-0 flex-1 items-center max-md:order-1 max-md:basis-full md:min-w-[200px]">
            <button
              type="button"
              data-testid={resetTestId}
              onClick={onToggleDefaultMode}
              aria-pressed={isDefaultMode}
              className="group/reset inline-flex h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center px-1 focus-visible:outline-none md:h-9"
            >
              {/* Drawn at 28px inside the 44px target */}
              <span
                className={cn(
                  'inline-flex h-7 items-center rounded-full px-2.5 text-xs font-semibold whitespace-nowrap transition-colors duration-[var(--motion-fast)]',
                  'group-focus-visible/reset:outline-2 group-focus-visible/reset:outline-offset-1 group-focus-visible/reset:outline-[var(--map-brand)]',
                  isDefaultMode
                    ? 'bg-[color-mix(in_srgb,var(--bar-accent)_13%,transparent)] text-[var(--bar-accent)]'
                    : 'bg-slate-900/6 text-[var(--hud-text-muted)] group-hover/reset:text-[var(--hud-text)] dark:bg-white/10'
                )}
              >
                {resetLabel}
              </span>
            </button>

            <input
              type="range"
              data-testid={sliderTestId}
              min={min}
              max={max}
              step={step}
              value={value}
              onChange={(e) => onChange(Number(e.target.value))}
              aria-label={sliderAriaLabel}
              aria-valuetext={readoutText}
              className="hud-range mx-1.5 h-11 min-w-0 flex-1 md:h-9"
              style={
                {
                  '--range-accent': 'var(--bar-accent)',
                  '--range-fill': `${fill}%`,
                } as React.CSSProperties
              }
            />

            <span
              data-testid={readoutTestId}
              className={cn(
                'min-w-12 shrink-0 px-1.5 text-right text-[13px] font-semibold whitespace-nowrap tabular-nums',
                readoutHighlighted ? 'text-[var(--bar-accent)]' : 'text-[var(--hud-text-muted)]'
              )}
            >
              {readoutText}
            </span>
          </div>

          {rightSlot}
        </div>

        {errorText && (
          <p className="px-2 pb-1.5 text-[11px] text-amber-700 dark:text-amber-300">{errorText}</p>
        )}
      </div>
    </div>
  );
}
