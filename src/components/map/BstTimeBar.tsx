'use client';

import React from 'react';
import { Clock } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface BstTimeBarProps {
  /** Whether any right-side panel/drawer is currently open (hides the bar on mobile). */
  anyRightDrawerOpen: boolean;
  isDark: boolean;
  /** Surface variant: `'editorial'` uses flat solid 1px borders (no blur); `'frosted'` preserves legacy News bar look. */
  variant?: 'editorial' | 'frosted';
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
 */
export function BstTimeBar({
  anyRightDrawerOpen,
  isDark,
  variant = 'editorial',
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
  const isEditorial = variant === 'editorial';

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
        className={cn(
          'pointer-events-auto flex w-full max-w-[660px] flex-col gap-2 border px-2 py-2 sm:px-3 max-md:gap-1 max-md:py-0.5',
          isEditorial
            ? cn(
                'rounded-xl shadow-sm',
                isDark
                  ? 'border-slate-800 bg-slate-950 text-slate-100'
                  : 'border-slate-300 bg-white text-slate-900'
              )
            : cn(
                'rounded-2xl shadow-2xl backdrop-blur-md',
                isDark
                  ? 'border-slate-800 bg-slate-950/90 text-slate-100'
                  : 'border-slate-200 bg-white/95 text-slate-900'
              )
        )}
      >
        {topSlot}

        <div className="flex flex-wrap items-center justify-between gap-2 max-md:gap-y-1">
          {/* On phones: metadata and the right slot on row 1, the scrubber on row 2. */}
          <div className="contents max-md:[&>*]:min-h-11 max-md:[&>*]:min-w-0 max-md:[&>*]:flex-1">
            {leftSlot}
          </div>

          <div className="flex min-w-0 flex-1 items-center gap-2 max-md:order-1 max-md:basis-full md:min-w-[200px]">
            <button
              type="button"
              data-testid={resetTestId}
              onClick={onToggleDefaultMode}
              aria-pressed={isDefaultMode}
              className={cn(
                'shrink-0 rounded-lg border px-2.5 py-1 text-sm font-semibold cursor-pointer transition-colors duration-150 max-md:h-11 max-md:min-w-11',
                isDefaultMode
                  ? isEditorial
                    ? isDark
                      ? 'border-slate-100 bg-slate-100 text-slate-950'
                      : 'border-slate-900 bg-slate-900 text-white'
                    : isDark
                      ? 'border-sky-500/45 bg-sky-500/20 text-sky-300'
                      : 'border-sky-300 bg-sky-50 text-sky-700'
                  : isDark
                    ? 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                    : 'border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200'
              )}
            >
              {resetLabel}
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
              className={cn(
                'h-6 min-w-0 flex-1 cursor-pointer max-md:h-11',
                isEditorial ? 'accent-[var(--map-brand)]' : 'accent-sky-500'
              )}
            />

            <span
              data-testid={readoutTestId}
              className={cn(
                'inline-flex min-w-[68px] shrink-0 items-center justify-end gap-1 whitespace-nowrap text-sm font-semibold tabular-nums',
                readoutHighlighted
                  ? isEditorial
                    ? 'text-[var(--map-brand)]'
                    : 'text-sky-500 dark:text-sky-400'
                  : isDark
                    ? 'text-slate-300'
                    : 'text-slate-600'
              )}
            >
              <Clock size={12} className="max-md:hidden" aria-hidden="true" />
              <span>{readoutText}</span>
            </span>
          </div>

          {rightSlot}
        </div>

        {errorText && (
          <p className="px-1 text-[11px] text-amber-600 dark:text-amber-300">{errorText}</p>
        )}
      </div>
    </div>
  );
}
