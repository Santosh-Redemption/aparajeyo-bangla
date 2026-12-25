'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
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
  /** Optional expandable row above the main scrubber (e.g. News category chips or Weather key). */
  topSlot?: React.ReactNode;
  /** Left metadata slot (e.g. compact date picker). */
  leftSlot?: React.ReactNode;
  /** Reset / Live / All-Day / Now button label. */
  resetLabel: string;
  /** Optional extra typography class for the reset label (e.g. uppercase tracking). */
  resetLabelClassName?: string;
  resetTestId?: string;
  /** True when the bar is in its default live/unscrubbed mode. */
  isDefaultMode: boolean;
  onToggleDefaultMode: () => void;
  /** Shows a subtle live status dot inside the reset pill. */
  showLiveDot?: boolean;
  /** Uses emerald tint when `isDefaultMode` is active. */
  liveTone?: boolean;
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
  /** Optional compact metadata badge (e.g. story count pill). */
  metaSlot?: React.ReactNode;
  /** Small muted line under the controls. */
  note?: string | null;
  /** Optional right-side action slot (e.g. News Topics filter button). */
  rightSlot?: React.ReactNode;
  /** Optional error notice below main controls. */
  errorText?: string | null;
  /** Collapses the mobile bar into a compact horizontal pill above the dock. */
  mobileCollapsible?: boolean;
  /** Short scrubbed label shown when mobile bar is collapsed (fallback if mobileCollapsedSummary unset). */
  mobileCollapsedLabel?: string | null;
  /** Compact summary node rendered inside the collapsed mobile horizontal bar. */
  mobileCollapsedSummary?: React.ReactNode;
  /** Optional compact notice strip rendered above the collapsed mobile pill (e.g. DryDayNotice). */
  mobileCollapsedNotice?: React.ReactNode;
  /** Optional localized active count badge label on the collapsed mobile bar. */
  mobileBadgeLabel?: string;
  /** Optional bottom strip inside the expanded mobile horizontal card (e.g. scrollable Topic chips). */
  mobileBottomSlot?: React.ReactNode;
  /** Accessible label for opening the mobile scrubber. */
  openLabel?: string;
  /** Accessible label for hiding the mobile scrubber. */
  hideLabel?: string;
  /** Fired whenever the mobile horizontal scrubber card opens or closes. */
  onMobileOpenChange?: (open: boolean) => void;
  /** Controlled desktop expanded/folded state (defaults to internal state starting expanded). */
  desktopOpen?: boolean;
  /** Fired whenever the desktop scrubber bar expands or folds. */
  onDesktopOpenChange?: (open: boolean) => void;
}

/**
 * Shared 24-hour BST Time-Bar primitive used by both `NewsTimeBar` and `WeatherTimeBar`.
 * Mounts only the active layout (`isMobile` horizontal pill/card above dock vs desktop compact bar)
 * to prevent duplicate controls, duplicate `data-hud-zone="time-bar"` elements, and selector conflicts.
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
  resetLabelClassName,
  resetTestId,
  isDefaultMode,
  onToggleDefaultMode,
  showLiveDot = false,
  liveTone = false,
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
  metaSlot,
  note,
  rightSlot,
  errorText,
  mobileCollapsible = true,
  mobileCollapsedLabel,
  mobileCollapsedSummary,
  mobileCollapsedNotice,
  mobileBadgeLabel,
  mobileBottomSlot,
  openLabel = 'Open time scrubber',
  hideLabel = 'Hide time scrubber',
  onMobileOpenChange,
  desktopOpen: desktopOpenProp,
  onDesktopOpenChange,
}: BstTimeBarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [internalDesktopOpen, setInternalDesktopOpen] = useState(true);
  const effectiveDesktopOpen = desktopOpenProp ?? internalDesktopOpen;
  const onMobileOpenChangeRef = useRef(onMobileOpenChange);
  const onDesktopOpenChangeRef = useRef(onDesktopOpenChange);
  useEffect(() => {
    onMobileOpenChangeRef.current = onMobileOpenChange;
  }, [onMobileOpenChange]);
  useEffect(() => {
    onDesktopOpenChangeRef.current = onDesktopOpenChange;
  }, [onDesktopOpenChange]);

  const fill = max > min ? ((value - min) / (max - min)) * 100 : 0;
  const showReadout = !hideReadout && (!isDefaultMode || showReadoutWhenDefault);
  const showMobileLayout = isMobile && mobileCollapsible;
  const effectiveMobileOpen = showMobileLayout && !anyRightDrawerOpen && mobileOpen;

  useEffect(() => {
    onMobileOpenChangeRef.current?.(effectiveMobileOpen);
    if ((!showMobileLayout || anyRightDrawerOpen) && mobileOpen) {
      queueMicrotask(() => setMobileOpen(false));
    }
  }, [effectiveMobileOpen, showMobileLayout, anyRightDrawerOpen, mobileOpen]);

  useEffect(() => {
    return () => {
      onMobileOpenChangeRef.current?.(false);
    };
  }, []);

  const setExpanded = (next: boolean) => {
    setMobileOpen(next);
  };

  const setDesktopExpanded = (next: boolean) => {
    if (desktopOpenProp === undefined) {
      setInternalDesktopOpen(next);
    }
    onDesktopOpenChangeRef.current?.(next);
  };

  const surfaceVars = {
    '--bar-accent': accent,
  } as React.CSSProperties;
  const rangeAccent = isDefaultMode && liveTone ? 'var(--map-brand)' : 'var(--bar-accent)';

  const renderResetPill = () => (
    <button
      type="button"
      data-testid={resetTestId}
      onClick={onToggleDefaultMode}
      aria-pressed={isDefaultMode}
      aria-label={resetLabel}
      className="group/reset inline-flex h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center px-0.5 focus-visible:outline-none md:h-9 md:px-1"
    >
      <span
        className={cn(
          'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold whitespace-nowrap transition-colors duration-[var(--motion-fast)]',
          'group-focus-visible/reset:outline-2 group-focus-visible/reset:outline-offset-1 group-focus-visible/reset:outline-[var(--map-brand)]',
          isDefaultMode && liveTone
            ? 'bg-emerald-600/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300'
            : isDefaultMode
              ? 'bg-[color-mix(in_srgb,var(--bar-accent)_13%,transparent)] text-[var(--bar-accent)]'
              : 'bg-slate-900/6 text-[var(--hud-text-muted)] group-hover/reset:text-[var(--hud-text)] dark:bg-white/10',
          resetLabelClassName
        )}
      >
        {showLiveDot && (
          <span
            aria-hidden="true"
            className={cn(
              'h-1.5 w-1.5 shrink-0 rounded-full',
              isDefaultMode
                ? 'bg-emerald-600 motion-safe:animate-pulse dark:bg-emerald-400'
                : 'bg-[var(--hud-text-muted)]'
            )}
          />
        )}
        <span>{resetLabel}</span>
      </span>
    </button>
  );

  if (showMobileLayout) {
    if (anyRightDrawerOpen) return null;

    const collapsedAriaLabel = [openLabel, mobileCollapsedLabel, mobileBadgeLabel]
      .filter(Boolean)
      .join(', ');

    return (
      <div
        data-testid={testId}
        className={cn(
          'pointer-events-none fixed z-30 flex justify-center'
        )}
        style={{
          left: effectiveMobileOpen
            ? 'max(12px, env(safe-area-inset-left, 0px))'
            : 'max(68px, calc(env(safe-area-inset-left, 0px) + 68px))',
          right: effectiveMobileOpen
            ? 'max(12px, env(safe-area-inset-right, 0px))'
            : 'max(68px, calc(env(safe-area-inset-right, 0px) + 68px))',
          bottom: 'calc(var(--hud-dock-top) + 8px)',
          ...surfaceVars,
        }}
      >
        {!effectiveMobileOpen ? (
          <div
            data-hud-zone="time-bar"
            className="pointer-events-auto flex w-fit max-w-full flex-col items-center"
          >
            {mobileCollapsedNotice && (
              <div className="mb-1.5 [@media(max-height:600px)]:hidden">
                {mobileCollapsedNotice}
              </div>
            )}
            <div className="flex h-11 w-fit max-w-full min-w-0 items-center gap-0.5 rounded-full border border-[var(--hud-border)] bg-[var(--hud-bg)] px-1 text-[var(--hud-text)] shadow-[var(--hud-shadow)] backdrop-blur-[var(--hud-blur)]">
              {renderResetPill()}
              <button
                type="button"
                data-testid="time-scrubber-mobile-toggle"
                aria-expanded={false}
                aria-label={collapsedAriaLabel}
                onClick={() => setExpanded(true)}
                className="relative flex h-11 min-h-11 min-w-11 cursor-pointer items-center justify-between gap-1.5 rounded-full pr-2 pl-1 text-left transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--map-brand)] dark:hover:bg-white/10"
              >
                <span className="flex min-w-0 items-center gap-1.5 truncate text-xs font-semibold tabular-nums">
                  {mobileCollapsedSummary ?? mobileCollapsedLabel ?? readoutText}
                </span>
                {mobileBadgeLabel && (
                  <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--bar-accent)] px-1.5 text-[10px] leading-none font-bold text-white tabular-nums dark:text-slate-950">
                    {mobileBadgeLabel}
                  </span>
                )}
                <ChevronUp
                  size={16}
                  aria-hidden="true"
                  className="shrink-0 text-[var(--hud-text-muted)]"
                />
              </button>
            </div>
          </div>
        ) : (
          <div
            data-testid="time-scrubber-mobile-rail"
            data-hud-zone="time-bar"
            className="pointer-events-auto flex w-full flex-col gap-1 border border-[var(--hud-border)] bg-[var(--hud-bg)] p-1.5 text-[var(--hud-text)] shadow-[var(--hud-shadow)] backdrop-blur-[var(--hud-blur)]"
            style={{ borderRadius: 'var(--radius-hud-container)' }}
          >
            {topSlot}

            <div className="flex min-w-0 items-center gap-1">
              {leftSlot && <div className="flex min-w-0 flex-1 items-center">{leftSlot}</div>}
              {renderResetPill()}
              {metaSlot && <div className="flex min-w-0 shrink-0 items-center">{metaSlot}</div>}
              <button
                type="button"
                data-testid="time-scrubber-mobile-toggle"
                aria-expanded={true}
                aria-label={hideLabel}
                onClick={() => setExpanded(false)}
                className="ml-auto inline-flex h-11 min-h-11 w-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--hud-text-muted)] transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 hover:text-[var(--hud-text)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--map-brand)] dark:hover:bg-white/10"
              >
                <ChevronDown size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center gap-2 px-1">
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
                className="hud-range h-11 min-w-14 flex-1"
                style={
                  {
                    '--range-accent': rangeAccent,
                    '--range-fill': `${fill}%`,
                  } as React.CSSProperties
                }
              />
              {showReadout && (
                <span
                  data-testid={readoutTestId}
                  className={cn(
                    'shrink-0 text-right text-[13px] font-semibold whitespace-nowrap tabular-nums',
                    readoutHighlighted ? 'text-[var(--bar-accent)]' : 'text-[var(--hud-text-muted)]'
                  )}
                >
                  {readoutText}
                </span>
              )}
            </div>

            {mobileBottomSlot}

            {errorText && (
              <p className="px-2 pb-1 text-[11px] text-amber-700 dark:text-amber-300">{errorText}</p>
            )}
            {note && (
              <p className="px-2 pb-0.5 text-right text-[11px] text-[var(--hud-text-muted)]">{note}</p>
            )}
          </div>
        )}
      </div>
    );
  }

  if (!effectiveDesktopOpen) {
    return (
      <div
        data-testid={testId}
        className={cn(
          'pointer-events-none flex w-full justify-center',
          anyRightDrawerOpen && 'max-md:hidden'
        )}
        style={surfaceVars}
      >
        <div
          data-hud-zone="time-bar"
          className="pointer-events-auto flex w-fit max-w-full flex-col items-center"
        >
          {mobileCollapsedNotice && <div className="mb-1.5">{mobileCollapsedNotice}</div>}
          <div className="flex h-11 w-fit max-w-full min-w-0 items-center gap-0.5 rounded-full border border-[var(--hud-border)] bg-[var(--hud-bg)] px-1 text-[var(--hud-text)] shadow-[var(--hud-shadow)] backdrop-blur-[var(--hud-blur)] md:h-10">
            {renderResetPill()}
            <button
              type="button"
              data-testid="time-scrubber-desktop-toggle"
              aria-expanded={false}
              aria-label={openLabel}
              onClick={() => setDesktopExpanded(true)}
              className="relative flex h-11 min-h-11 min-w-11 cursor-pointer items-center gap-2 rounded-full pr-2.5 pl-1 text-left transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--map-brand)] md:h-9 md:min-h-9 dark:hover:bg-white/10"
            >
              <span className="flex min-w-0 items-center gap-1.5 truncate text-xs font-semibold tabular-nums">
                {mobileCollapsedSummary ?? mobileCollapsedLabel ?? readoutText}
              </span>
              {mobileBadgeLabel && (
                <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--bar-accent)] px-1.5 text-[10px] leading-none font-bold text-white tabular-nums dark:text-slate-950">
                  {mobileBadgeLabel}
                </span>
              )}
              <ChevronUp
                size={15}
                aria-hidden="true"
                className="shrink-0 text-[var(--hud-text-muted)]"
              />
            </button>
          </div>
        </div>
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
            {renderResetPill()}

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
                  '--range-accent': rangeAccent,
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

          {metaSlot && (
            <div className="flex min-w-0 shrink-0 items-center pl-0.5">{metaSlot}</div>
          )}

          {rightSlot}

          <button
            type="button"
            data-testid="time-scrubber-desktop-toggle"
            aria-expanded={true}
            aria-label={hideLabel}
            onClick={() => setDesktopExpanded(false)}
            className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-hud-control)] text-[var(--hud-text-muted)] transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 hover:text-[var(--hud-text)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--map-brand)] md:h-9 md:w-9 dark:hover:bg-white/10"
          >
            <ChevronDown size={15} aria-hidden="true" />
          </button>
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
