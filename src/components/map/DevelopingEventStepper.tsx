'use client';

import React, { useCallback, useEffect, useMemo } from 'react';
import { Pause, Play, X } from 'lucide-react';
import { formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { ScrollRail } from '@/components/hud/primitives';
import { cn } from '@/lib/utils';
import { hasPushedPanelHistoryEntry } from '@/lib/mapHistory';
import { shouldUseCrisisClusterMode } from './crisisLayout';

export function formatShortBstDate(bstDate: string, lang: 'en' | 'bn'): string {
  const parts = bstDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return bstDate;
  const [y, m, d] = parts;
  try {
    return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric',
    }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return bstDate;
  }
}

export function formatEventAllDaysLabel(totalCount: number, lang: 'en' | 'bn'): string {
  return lang === 'bn'
    ? `সব · ${formatNumber(totalCount, 'bn')}`
    : `All · ${totalCount}`;
}

export function formatEventDayChipLabel(
  dayNumber: number,
  bstDate: string,
  lang: 'en' | 'bn'
): string {
  const dateLabel = formatShortBstDate(bstDate, lang);
  return lang === 'bn'
    ? `দিন ${formatNumber(dayNumber, 'bn')} · ${dateLabel}`
    : `D${dayNumber} · ${dateLabel}`;
}

/**
 * Multi-day Event Story Mode stepper shown whenever `lens === 'news'` and
 * `activeDevelopingEventId !== null`: in the top banner column below 768px,
 * in the measured bottom stack in place of `NewsTimeBar` above that.
 */
export function DevelopingEventStepper({ inColumn = false }: { inColumn?: boolean }) {
  const lens = useMapStore((s) => s.lens);
  const activeDevelopingEventId = useMapStore((s) => s.activeDevelopingEventId);
  const detail = useMapStore((s) => s.activeDevelopingEventDetail);
  const selectedEventBstDate = useMapStore((s) => s.selectedEventBstDate);
  const eventReplayPlaying = useMapStore((s) => s.eventReplayPlaying);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const setEventDayFilter = useMapStore((s) => s.setEventDayFilter);
  const setEventReplayPlaying = useMapStore((s) => s.setEventReplayPlaying);
  const exitDevelopingEvent = useMapStore((s) => s.exitDevelopingEvent);

  const dayEntries = useMemo(() => {
    if (!detail) return [];
    const byDate = new Map<string, { dayNumber: number; count: number }>();
    for (const item of detail.developments) {
      const existing = byDate.get(item.bst_date);
      if (!existing) {
        byDate.set(item.bst_date, { dayNumber: item.day_number, count: 1 });
      } else {
        existing.count += 1;
        if (item.day_number < existing.dayNumber) {
          existing.dayNumber = item.day_number;
        }
      }
    }
    return Array.from(byDate.entries())
      .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
      .map(([bstDate, meta]) => ({ bstDate, dayNumber: meta.dayNumber, count: meta.count }));
  }, [detail]);

  const maxDayCount = useMemo(
    () => Math.max(1, ...dayEntries.map((e) => e.count)),
    [dayEntries]
  );

  useEffect(() => {
    if (!eventReplayPlaying || dayEntries.length < 2) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setInterval(() => {
      const current = useMapStore.getState().selectedEventBstDate;
      if (current === null) {
        setEventDayFilter(dayEntries[0].bstDate);
        return;
      }
      const idx = dayEntries.findIndex((d) => d.bstDate === current);
      if (idx === -1 || idx >= dayEntries.length - 1) {
        setEventReplayPlaying(false);
      } else {
        setEventDayFilter(dayEntries[idx + 1].bstDate);
      }
    }, reduced ? 2400 : 1800);
    return () => window.clearInterval(timer);
  }, [eventReplayPlaying, dayEntries, setEventDayFilter, setEventReplayPlaying]);

  const toggleReplay = useCallback(() => {
    const state = useMapStore.getState();
    if (state.eventReplayPlaying) {
      setEventReplayPlaying(false);
      return;
    }
    if (
      dayEntries.length > 0 &&
      (state.selectedEventBstDate === null ||
        state.selectedEventBstDate === dayEntries[dayEntries.length - 1].bstDate)
    ) {
      setEventDayFilter(dayEntries[0].bstDate);
    }
    setEventReplayPlaying(true);
  }, [dayEntries, setEventDayFilter, setEventReplayPlaying]);

  useEffect(() => {
    if (lens !== 'news' || activeDevelopingEventId === null || dayEntries.length <= 1) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.key !== ' ' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.matches('input, textarea, select') ||
          target.isContentEditable ||
          target.closest(
            'button, a, [role="button"], [role="switch"], [data-testid="developing-event-drawer"], [role="dialog"], aside'
          ))
      ) {
        return;
      }
      e.preventDefault();
      toggleReplay();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lens, activeDevelopingEventId, dayEntries.length, toggleReplay]);

  const showSparkbars = useMemo(
    () => shouldUseCrisisClusterMode(detail),
    [detail]
  );

  const handleExit = useCallback(() => {
    if (typeof window !== 'undefined' && hasPushedPanelHistoryEntry()) {
      window.history.back();
    } else {
      exitDevelopingEvent();
    }
  }, [exitDevelopingEvent]);

  if (lens !== 'news' || activeDevelopingEventId === null) {
    return null;
  }

  const isDark = theme === 'dark';
  const isBn = language === 'bn';
  const totalCount = detail?.cluster_count ?? detail?.developments.length ?? 0;
  const exitLabel = t('news.backToAll', isBn ? 'bn' : 'en');
  const replayLabel = eventReplayPlaying
    ? isBn
      ? 'রিপ্লে থামান'
      : 'Pause replay'
    : isBn
      ? 'দিনভিত্তিক রিপ্লে চালান'
      : 'Play day-by-day replay';

  return (
    <div
      data-testid="developing-event-stepper"
      className="pointer-events-none flex w-full justify-center"
    >
      <div
        data-hud-zone="event-stepper"
        className={cn(
          'pointer-events-auto flex max-w-[540px] items-center gap-1 rounded-full border px-1.5',
          'bg-[var(--hud-bg)] border-[var(--hud-border)] text-[var(--hud-text)] shadow-[var(--hud-shadow)] backdrop-blur-[var(--hud-blur)]',
          inColumn ? 'h-9 w-full' : 'h-8 w-fit'
        )}
      >
        {dayEntries.length > 1 && (
          <button
            type="button"
            data-testid="event-replay-toggle"
            aria-pressed={eventReplayPlaying}
            aria-label={replayLabel}
            title={replayLabel}
            onClick={toggleReplay}
            className={cn(
              'group inline-flex shrink-0 cursor-pointer items-center justify-center focus-visible:outline-none',
              inColumn
                ? 'h-11 w-11 -my-1.5 -ml-2.5'
                : 'relative h-6 w-6 rounded-full after:absolute after:-inset-2.5 lg:after:hidden'
            )}
          >
            <span
              className={cn(
                'inline-flex h-6 w-6 items-center justify-center rounded-full text-white transition-colors duration-[var(--motion-fast)]',
                'group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-[var(--map-brand)]',
                detail?.sensitivity_tier === 'trending'
                  ? 'bg-blue-600 group-hover:bg-blue-700'
                  : 'bg-red-600 group-hover:bg-red-700'
              )}
            >
              {eventReplayPlaying ? (
                <Pause size={10} aria-hidden="true" />
              ) : (
                <Play size={10} aria-hidden="true" />
              )}
            </span>
          </button>
        )}

        {/* On mobile, overhang 4px invisibly above/below the 36px strip so 44px hit areas never clip */}
        <ScrollRail
          activeKey={selectedEventBstDate ?? 'all'}
          className={cn(
            'min-w-0 flex-1 gap-1',
            inColumn ? '-my-1.5 -mx-1 h-11 px-1 py-0' : '-my-1 px-0.5 py-1'
          )}
        >
          <button
            type="button"
            data-testid="event-day-all"
            aria-pressed={selectedEventBstDate === null}
            data-rail-active={selectedEventBstDate === null}
            onClick={() => {
              setEventReplayPlaying(false);
              setEventDayFilter(null);
            }}
            className={cn(
              'group inline-flex shrink-0 cursor-pointer items-center justify-center focus-visible:outline-none',
              inColumn
                ? 'h-11 min-w-11'
                : 'relative h-6 after:absolute after:-inset-x-1 after:-inset-y-2.5 lg:after:hidden'
            )}
          >
            <span
              className={cn(
                'inline-flex h-6 items-center justify-center rounded-full border px-2 text-xs font-semibold whitespace-nowrap tabular-nums transition-colors duration-[var(--motion-fast)]',
                'group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-[var(--map-brand)]',
                selectedEventBstDate === null
                  ? isDark
                    ? 'bg-slate-100 text-slate-950 border-slate-100'
                    : 'bg-slate-900 text-white border-slate-900'
                  : isDark
                    ? 'bg-slate-900 text-slate-300 border-slate-800 group-hover:bg-slate-800'
                    : 'bg-slate-50 text-slate-700 border-slate-200 group-hover:bg-slate-100'
              )}
            >
              {formatEventAllDaysLabel(totalCount, language)}
            </span>
          </button>

          {dayEntries.map(({ bstDate, dayNumber, count }) => {
            const active = selectedEventBstDate === bstDate;
            const barPct = Math.max(14, Math.round((count / maxDayCount) * 100));
            return (
              <button
                key={bstDate}
                type="button"
                data-testid={`event-day-${bstDate}`}
                aria-pressed={active}
                data-rail-active={active}
                onClick={() => {
                  setEventReplayPlaying(false);
                  setEventDayFilter(bstDate);
                }}
                className={cn(
                  'group inline-flex shrink-0 cursor-pointer items-center justify-center focus-visible:outline-none',
                  inColumn
                    ? 'h-11 min-w-11'
                    : 'relative h-6 after:absolute after:-inset-x-1 after:-inset-y-2.5 lg:after:hidden'
                )}
              >
                <span
                  className={cn(
                    'relative inline-flex h-6 items-center justify-center rounded-full border px-2 text-xs font-medium whitespace-nowrap tabular-nums transition-colors duration-[var(--motion-fast)]',
                    'group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-[var(--map-brand)]',
                    active
                      ? isDark
                        ? 'bg-slate-100 text-slate-950 border-slate-100 font-semibold'
                        : 'bg-slate-900 text-white border-slate-900 font-semibold'
                      : isDark
                        ? 'bg-slate-900 text-slate-300 border-slate-800 group-hover:bg-slate-800'
                        : 'bg-slate-50 text-slate-700 border-slate-200 group-hover:bg-slate-100'
                  )}
                >
                  <span className={showSparkbars ? '-mt-0.5 leading-none' : 'leading-none'}>
                    {formatEventDayChipLabel(dayNumber, bstDate, language)}
                  </span>
                  {showSparkbars && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-2.5 bottom-[2px] h-[2px] overflow-hidden rounded-full bg-slate-400/25"
                    >
                      <span
                        className={cn(
                          'block h-full rounded-full',
                          detail?.sensitivity_tier === 'trending'
                            ? 'bg-blue-500'
                            : 'bg-red-500'
                        )}
                        style={{ width: `${barPct}%` }}
                      />
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </ScrollRail>

        <button
          type="button"
          data-testid="exit-event-mode"
          onClick={handleExit}
          aria-label={t('news.backToAll', isBn ? 'bn' : 'en')}
          title={exitLabel}
          className={cn(
            'group inline-flex shrink-0 cursor-pointer items-center justify-center focus-visible:outline-none',
            inColumn
              ? 'h-11 w-11 -my-1.5 -mr-2.5'
              : 'relative h-6 w-6 rounded-full after:absolute after:-inset-2.5 lg:after:hidden'
          )}
        >
          <span
            className={cn(
              'inline-flex h-6 w-6 items-center justify-center rounded-full transition-colors duration-[var(--motion-fast)]',
              'group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-[var(--map-brand)]',
              isDark
                ? 'text-slate-300 group-hover:bg-white/10 group-hover:text-white'
                : 'text-slate-600 group-hover:bg-slate-900/6 group-hover:text-slate-900'
            )}
          >
            <X size={12} aria-hidden="true" />
          </span>
        </button>
      </div>
    </div>
  );
}
