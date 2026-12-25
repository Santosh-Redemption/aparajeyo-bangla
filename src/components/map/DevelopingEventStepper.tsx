'use client';

import React, { useCallback, useEffect, useMemo } from 'react';
import { CalendarDays, Pause, Play, X } from 'lucide-react';
import { formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { ScrollRail } from '@/components/hud/primitives';
import { cn } from '@/lib/utils';
import { CRISIS_CLUSTER_THRESHOLD, getLocalizedEventSteps } from './crisisLayout';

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
    () => getLocalizedEventSteps(detail, null).length > CRISIS_CLUSTER_THRESHOLD,
    [detail]
  );

  if (lens !== 'news' || activeDevelopingEventId === null) {
    return null;
  }

  const isDark = theme === 'dark';
  const isBn = language === 'bn';
  const totalCount = detail?.cluster_count ?? detail?.developments.length ?? 0;

  return (
    <div
      data-testid="developing-event-stepper"
      className="pointer-events-none flex w-full justify-center"
    >
      <div
        data-hud-zone="event-stepper"
        className={cn(
          'pointer-events-auto flex w-full max-w-[660px] items-center justify-between gap-2 rounded-xl border px-2.5 py-2 shadow-sm',
          isDark
            ? 'bg-slate-950/95 border-slate-800 text-slate-100'
            : 'bg-white/95 border-slate-200 text-slate-900'
        )}
      >
        {/* -my-1 cancels the rail padding so the card height is unchanged */}
        <ScrollRail className="-my-1 min-w-0 flex-1 gap-1.5">
          {dayEntries.length > 1 && (
            <button
              type="button"
              data-testid="event-replay-toggle"
              aria-pressed={eventReplayPlaying}
              aria-label={
                eventReplayPlaying
                  ? isBn
                    ? 'রিপ্লে থামান'
                    : 'Pause replay'
                  : isBn
                    ? 'দিনভিত্তিক রিপ্লে চালান'
                    : 'Play day-by-day replay'
              }
              onClick={toggleReplay}
              className={cn(
                'inline-flex shrink-0 items-center justify-center gap-1 rounded-[8px] px-2 py-1 text-xs font-bold text-white cursor-pointer transition-colors',
                inColumn && 'min-h-11 min-w-11',
                detail?.sensitivity_tier === 'trending'
                  ? 'bg-blue-600 hover:bg-blue-700'
                  : 'bg-red-600 hover:bg-red-700'
              )}
            >
              {eventReplayPlaying ? (
                <Pause size={12} aria-hidden="true" />
              ) : (
                <Play size={12} aria-hidden="true" />
              )}
            </button>
          )}

          <CalendarDays
            size={14}
            className="shrink-0 text-[var(--hud-text-muted)]"
            aria-hidden="true"
          />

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
              'shrink-0 rounded-[8px] border px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors duration-[var(--motion-fast)] cursor-pointer',
              inColumn && 'min-h-11 min-w-11 text-sm',
              selectedEventBstDate === null
                ? isDark
                  ? 'bg-slate-100 text-slate-950 border-slate-100'
                  : 'bg-slate-900 text-white border-slate-900'
                : isDark
                  ? 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            )}
          >
            {isBn
              ? `সব দিন (${formatNumber(totalCount, 'bn')})`
              : `All Days (${totalCount})`}
          </button>

          {dayEntries.map(({ bstDate, dayNumber, count }) => {
            const active = selectedEventBstDate === bstDate;
            const dateLabel = formatShortBstDate(bstDate, language);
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
                  'relative shrink-0 rounded-[8px] border px-2.5 text-xs font-medium tabular-nums transition-colors duration-[var(--motion-fast)] cursor-pointer',
                  showSparkbars ? 'pt-1 pb-2' : 'py-1',
                  inColumn && 'min-h-11 text-sm',
                  active
                    ? isDark
                      ? 'bg-slate-100 text-slate-950 border-slate-100 font-semibold'
                      : 'bg-slate-900 text-white border-slate-900 font-semibold'
                    : isDark
                      ? 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                )}
              >
                <span>
                  {isBn
                    ? `দিন ${formatNumber(dayNumber, 'bn')} · ${dateLabel}`
                    : `Day ${dayNumber} · ${dateLabel}`}
                </span>
                {showSparkbars && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-2 bottom-0.5 h-[3px] overflow-hidden rounded-full bg-slate-400/25"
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
              </button>
            );
          })}
        </ScrollRail>

        <button
          type="button"
          data-testid="exit-event-mode"
          onClick={exitDevelopingEvent}
          aria-label={inColumn ? t('news.backToAll', isBn ? 'bn' : 'en') : undefined}
          className={cn(
            'inline-flex shrink-0 items-center justify-center gap-1 rounded-[8px] border text-xs font-semibold transition-colors duration-[var(--motion-fast)] cursor-pointer',
            inColumn ? 'h-11 w-11' : 'px-2.5 py-1',
            isDark
              ? 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
              : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]'
          )}
        >
          <X size={13} aria-hidden="true" />
          {!inColumn && <span>{t('news.backToAll', isBn ? 'bn' : 'en')}</span>}
        </button>
      </div>
    </div>
  );
}
