'use client';

import React, { useMemo } from 'react';
import { CalendarDays, X } from 'lucide-react';
import { formatNumber } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { ScrollRail } from '@/components/hud/primitives';
import { cn } from '@/lib/utils';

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
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const setEventDayFilter = useMapStore((s) => s.setEventDayFilter);
  const exitDevelopingEvent = useMapStore((s) => s.exitDevelopingEvent);

  const dayEntries = useMemo(() => {
    if (!detail) return [];
    const byDate = new Map<string, number>();
    for (const item of detail.developments) {
      const existing = byDate.get(item.bst_date);
      if (existing === undefined || item.day_number < existing) {
        byDate.set(item.bst_date, item.day_number);
      }
    }
    return Array.from(byDate.entries())
      .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
      .map(([bstDate, dayNumber]) => ({ bstDate, dayNumber }));
  }, [detail]);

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
            onClick={() => setEventDayFilter(null)}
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

          {dayEntries.map(({ bstDate, dayNumber }) => {
            const active = selectedEventBstDate === bstDate;
            const dateLabel = formatShortBstDate(bstDate, language);
            return (
              <button
                key={bstDate}
                type="button"
                data-testid={`event-day-${bstDate}`}
                aria-pressed={active}
                data-rail-active={active}
                onClick={() => setEventDayFilter(bstDate)}
                className={cn(
                  'shrink-0 rounded-[8px] border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors duration-[var(--motion-fast)] cursor-pointer',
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
                {isBn
                  ? `দিন ${formatNumber(dayNumber, 'bn')} · ${dateLabel}`
                  : `Day ${dayNumber} · ${dateLabel}`}
              </button>
            );
          })}
        </ScrollRail>

        <button
          type="button"
          data-testid="exit-event-mode"
          onClick={exitDevelopingEvent}
          aria-label={inColumn ? (isBn ? 'ইভেন্ট ছাড়ুন' : 'Exit Event Mode') : undefined}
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
          {!inColumn && <span>{isBn ? 'ইভেন্ট ছাড়ুন' : 'Exit Event Mode'}</span>}
        </button>
      </div>
    </div>
  );
}
