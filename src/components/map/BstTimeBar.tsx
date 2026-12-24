'use client';

import React, { useState } from 'react';
import { Clock, X } from 'lucide-react';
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
  /** Selects the active layout so only one set of controls mounts in the DOM. */
  isMobile?: boolean;
  /** Colour of the slider, the pressed reset chip and a scrubbed readout. */
  accent?: string;
  testId?: string;
  /** Compact desktop container width class. */
  maxWidthClass?: string;
  /** Optional expandable row above the main scrubber (e.g. News category chips). */
  topSlot?: React.ReactNode;
  /** Left metadata slot (e.g. compact date picker or Weather forecast offset badge). */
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
  /** Formatted BST time label shown at right of slider when scrubbed (or always if showReadoutWhenDefault). */
  readoutText: string;
  readoutTestId?: string;
  readoutHighlighted?: boolean;
  /** Whether to show readout text in default/unscrubbed mode. */
  showReadoutWhenDefault?: boolean;
  /** Keeps the readout for screen readers only, when the caller shows the time elsewhere. */
  hideReadout?: boolean;
  /** Small muted line under the controls. */
  note?: string | null;
  /** Optional right-side action slot (e.g. News Topics filter button). */
  rightSlot?: React.ReactNode;
  /** Optional error notice below main controls. */
  errorText?: string | null;
  /** Collapses the mobile bar into a right-edge pill + vertical glass rail. */
  mobileCollapsible?: boolean;
  /** Short scrubbed label shown next to the Clock icon on the collapsed mobile pill. */
  mobileCollapsedLabel?: string | null;
  /** Optional localized active count badge label on the collapsed mobile pill. */
  mobileBadgeLabel?: string;
  /** Optional compact metadata rendered inside the expanded mobile rail when scrubbed (e.g. offset). */
  mobileMetaSlot?: React.ReactNode;
  /** Optional vertical icon buttons rendered below the mobile rail slider. */
  mobileVerticalActions?: React.ReactNode;
  /** Optional popover anchored immediately to the left of the expanded mobile rail. */
  mobilePopoverSlot?: React.ReactNode;
  /** Accessible label for opening the mobile scrubber. */
  openLabel?: string;
  /** Accessible label for hiding the mobile scrubber. */
  hideLabel?: string;
  /** Fired whenever the mobile vertical rail opens or closes. */
  onMobileOpenChange?: (open: boolean) => void;
}

/**
 * Shared 24-hour BST Time-Bar primitive used by both `NewsTimeBar` and `WeatherTimeBar`.
 * Mounts only the active layout (`isMobile` vertical rail vs desktop compact bar) to prevent
 * duplicate controls, duplicate `data-hud-zone="time-bar"` elements, and strict-mode selector conflicts.
 */
export function BstTimeBar({
  anyRightDrawerOpen,
  isMobile = false,
  accent = 'var(--map-brand)',
  testId,
  maxWidthClass = 'max-w-[400px]',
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
  showReadoutWhenDefault = false,
  hideReadout = false,
  note,
  rightSlot,
  errorText,
  mobileCollapsible = true,
  mobileCollapsedLabel,
  mobileBadgeLabel,
  mobileMetaSlot,
  mobileVerticalActions,
  mobilePopoverSlot,
  openLabel = 'Open time scrubber',
  hideLabel = 'Hide time scrubber',
  onMobileOpenChange,
}: BstTimeBarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const fill = max > min ? ((value - min) / (max - min)) * 100 : 0;
  const showReadout = !hideReadout && (!isDefaultMode || showReadoutWhenDefault);
  const showMobileLayout = isMobile && mobileCollapsible;

  const setExpanded = (next: boolean) => {
    setMobileOpen(next);
    onMobileOpenChange?.(next);
  };

  const surfaceVars = {
    '--bar-accent': accent,
  } as React.CSSProperties;

  if (showMobileLayout) {
    if (anyRightDrawerOpen) return null;

    const collapsedAriaLabel = [openLabel, mobileCollapsedLabel, mobileBadgeLabel]
      .filter(Boolean)
      .join(', ');

    return (
      <div
        data-testid={testId}
        className="pointer-events-auto fixed z-30 flex flex-col items-end"
        style={{
          right: 'max(10px, env(safe-area-inset-right, 0px))',
          bottom: 'calc(var(--hud-dock-top) + 56px)',
          ...surfaceVars,
        }}
      >
        {!mobileOpen ? (
          <button
            type="button"
            data-testid="time-scrubber-mobile-toggle"
            aria-expanded={false}
            aria-label={collapsedAriaLabel}
            onClick={() => setExpanded(true)}
            className={cn(
              'relative inline-flex h-11 min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--hud-border)] bg-[var(--hud-bg)] px-3 text-[var(--hud-text)] shadow-[var(--hud-shadow)] backdrop-blur-[var(--hud-blur)]',
              'transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 dark:hover:bg-white/10',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]'
            )}
          >
            <Clock
              size={18}
              aria-hidden="true"
              className={cn(
                'shrink-0',
                mobileCollapsedLabel ? 'text-[var(--bar-accent)]' : 'text-[var(--hud-text)]'
              )}
            />
            {mobileCollapsedLabel && (
              <span className="text-[11px] font-semibold whitespace-nowrap text-[var(--bar-accent)] tabular-nums">
                {mobileCollapsedLabel}
              </span>
            )}
            {mobileBadgeLabel && (
              <span className="absolute -top-1 -right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--bar-accent)] px-1 text-[10px] leading-none font-bold text-white tabular-nums">
                {mobileBadgeLabel}
              </span>
            )}
          </button>
        ) : (
          <div className="relative flex items-end">
            {(mobilePopoverSlot || errorText) && (
              <div className="absolute right-[calc(100%+8px)] bottom-0 z-40 flex flex-col items-end gap-1.5">
                {mobilePopoverSlot}
                {errorText && (
                  <p className="max-w-[220px] rounded-[var(--radius-hud-control)] border border-[var(--hud-border)] bg-[var(--hud-bg)] px-2.5 py-1.5 text-[11px] text-amber-700 shadow-[var(--hud-shadow)] backdrop-blur-[var(--hud-blur)] dark:text-amber-300">
                    {errorText}
                  </p>
                )}
              </div>
            )}

            <div
              data-testid="time-scrubber-mobile-rail"
              data-hud-zone="time-bar"
              className="flex w-[52px] flex-col items-center gap-1 rounded-[16px] border border-[var(--hud-border)] bg-[var(--hud-bg)] py-1 text-[var(--hud-text)] shadow-[var(--hud-shadow)] backdrop-blur-[var(--hud-blur)]"
            >
              <button
                type="button"
                data-testid="time-scrubber-mobile-toggle"
                aria-expanded={true}
                aria-label={hideLabel}
                onClick={() => setExpanded(false)}
                className="inline-flex h-11 min-h-11 w-11 min-w-11 cursor-pointer items-center justify-center rounded-full text-[var(--hud-text-muted)] transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 hover:text-[var(--hud-text)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--map-brand)] dark:hover:bg-white/10"
              >
                <X size={16} aria-hidden="true" />
              </button>

              <button
                type="button"
                data-testid={resetTestId}
                onClick={onToggleDefaultMode}
                aria-pressed={isDefaultMode}
                aria-label={resetLabel}
                className="group/mreset inline-flex h-11 min-h-11 w-11 min-w-11 cursor-pointer items-center justify-center focus-visible:outline-none"
              >
                <span
                  className={cn(
                    'inline-flex max-w-[44px] items-center justify-center truncate rounded-full px-1.5 py-0.5 text-[10px] font-semibold transition-colors duration-[var(--motion-fast)]',
                    'group-focus-visible/mreset:outline-2 group-focus-visible/mreset:outline-offset-1 group-focus-visible/mreset:outline-[var(--map-brand)]',
                    isDefaultMode
                      ? 'bg-[color-mix(in_srgb,var(--bar-accent)_13%,transparent)] text-[var(--bar-accent)]'
                      : 'bg-slate-900/6 text-[var(--hud-text-muted)] dark:bg-white/10'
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
                className="hud-range-vertical"
                style={
                  {
                    '--range-accent': 'var(--bar-accent)',
                    '--range-fill': `${fill}%`,
                  } as React.CSSProperties
                }
              />

              {mobileMetaSlot}

              {showReadout && (
                <span
                  data-testid={readoutTestId}
                  className={cn(
                    'max-w-[48px] px-0.5 text-center text-[10px] leading-tight font-semibold tabular-nums',
                    readoutHighlighted ? 'text-[var(--bar-accent)]' : 'text-[var(--hud-text-muted)]'
                  )}
                >
                  {readoutText}
                </span>
              )}

              {mobileVerticalActions}

              {note && (
                <span className="px-0.5 text-center text-[10px] leading-tight text-[var(--hud-text-muted)]">
                  {note}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      data-testid={testId}
      className={cn(
        'pointer-events-none flex w-full justify-center',
        anyRightDrawerOpen && 'max-md:hidden'
      )}
    >
      {/* Desktop compact single-row bar */}
      <div
        data-hud-zone="time-bar"
        className={cn(
          'pointer-events-auto flex w-full flex-col border border-[var(--hud-border)] bg-[var(--hud-bg)] px-1.5 py-1 text-[var(--hud-text)] shadow-[var(--hud-shadow)] backdrop-blur-[var(--hud-blur)]',
          maxWidthClass
        )}
        style={{
          borderRadius: 'var(--radius-hud-container)',
          ...surfaceVars,
        }}
      >
        {topSlot}

        <div className="flex items-center gap-1">
          {leftSlot && <div className="flex min-w-0 shrink-0 items-center">{leftSlot}</div>}

          <div className="flex min-w-0 flex-1 items-center">
            <button
              type="button"
              data-testid={resetTestId}
              onClick={onToggleDefaultMode}
              aria-pressed={isDefaultMode}
              className="group/reset inline-flex h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center px-1 focus-visible:outline-none md:h-9"
            >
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
              className="hud-range mx-1.5 h-11 min-w-14 flex-1 md:h-9"
              style={
                {
                  '--range-accent': 'var(--bar-accent)',
                  '--range-fill': `${fill}%`,
                } as React.CSSProperties
              }
            />

            {showReadout && (
              <span
                data-testid={readoutTestId}
                className={cn(
                  'shrink-0 px-1.5 text-right text-[13px] font-semibold whitespace-nowrap tabular-nums',
                  readoutHighlighted ? 'text-[var(--bar-accent)]' : 'text-[var(--hud-text-muted)]'
                )}
              >
                {readoutText}
              </span>
            )}
          </div>

          {rightSlot}
        </div>

        {errorText && (
          <p className="px-2 pb-1 text-[11px] text-amber-700 dark:text-amber-300">{errorText}</p>
        )}
        {note && (
          <p className="px-2 pb-0.5 text-right text-[11px] text-[var(--hud-text-muted)]">{note}</p>
        )}
      </div>
    </div>
  );
}
