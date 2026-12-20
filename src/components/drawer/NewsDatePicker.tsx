'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { getTodayBstDate, isValidBstDate } from '@/features/news';
import { toBanglaDigits } from '@/features/weather';
import { Popover } from '@/components/hud/primitives';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import type { Language } from '@/types';

const EN_WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

/**
 * A new date clears the day's slice, which swaps the list view (twice, once data returns) and
 * remounts this picker, so the popover's own focus restore is lost. A freshly mounted picker
 * takes focus back while this window is open and focus has fallen to the page.
 */
const FOCUS_RESTORE_MS = 4000;
let restoreFocusUntil = 0;
const armFocusRestore = () => {
  restoreFocusUntil = Date.now() + FOCUS_RESTORE_MS;
};
const focusRestoreArmed = () => Date.now() < restoreFocusUntil;

const pad = (n: number) => String(n).padStart(2, '0');
const toIso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

function parseIso(iso: string): { y: number; m: number } {
  const [y, m] = iso.split('-').map(Number);
  return { y, m: m - 1 };
}

function formatUtc(iso: string, lang: Language, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
    ...opts,
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`));
}

/** Trigger label: `21 Dec` / `২১ ডিসেম্বর`, with the year only when it is not this year. */
function triggerLabel(date: string, today: string, lang: Language): string {
  return formatUtc(date, lang, {
    day: 'numeric',
    month: 'short',
    year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
  });
}

/**
 * Compact BST date picker for the district News panel. Reads and writes the same `newsDate` as
 * the map's News time bar, so both always show the same day. Future days are disabled.
 */
export function NewsDatePicker({ language }: { language: Language }) {
  const newsDate = useMapStore((s) => s.newsDate);
  const setNewsDate = useMapStore((s) => s.setNewsDate);
  const isBn = language === 'bn';
  const today = getTodayBstDate();
  const selected = isValidBstDate(newsDate) ? newsDate : today;

  const triggerElRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (focusRestoreArmed() && document.activeElement === document.body) {
      triggerElRef.current?.focus();
    }
  }, []);
  const [view, setView] = useState(() => parseIso(selected));

  const todayView = parseIso(today);
  const atCurrentMonth = view.y === todayView.y && view.m === todayView.m;

  const weekdays = useMemo(
    () =>
      isBn
        ? Array.from({ length: 7 }, (_, i) =>
            new Intl.DateTimeFormat('bn-BD', { weekday: 'short', timeZone: 'UTC' }).format(
              new Date(Date.UTC(2023, 0, 1 + i))
            )
          )
        : [...EN_WEEKDAYS],
    [isBn]
  );

  const monthStartIso = toIso(view.y, view.m, 1);
  const leading = new Date(`${monthStartIso}T00:00:00Z`).getUTCDay();
  const daysInMonth = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const monthLabel = formatUtc(monthStartIso, language, { month: 'long', year: 'numeric' });
  // The one day in the Tab order: the selected day, or the 1st when the selection is in another month
  const stopDay = selected.slice(0, 7) === monthStartIso.slice(0, 7) ? Number(selected.slice(8)) : 1;
  const digits = (n: number) => (isBn ? toBanglaDigits(n) : String(n));

  const step = (delta: number) =>
    setView((v) => {
      const d = new Date(Date.UTC(v.y, v.m + delta, 1));
      return { y: d.getUTCFullYear(), m: d.getUTCMonth() };
    });

  const pick = (iso: string) => {
    if (iso > today) return;
    setNewsDate(iso);
    setOpen(false);
    armFocusRestore();
  };

  const handleOpenChange = (next: boolean) => {
    if (next) setView(parseIso(selected));
    setOpen(next);
  };

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const delta =
      e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' ? -7 : e.key === 'ArrowDown' ? 7 : 0;
    if (!delta) return;
    const current = (document.activeElement as HTMLElement | null)?.dataset.day;
    if (!current) return;
    e.preventDefault();
    const next = Number(current) + delta;
    e.currentTarget
      .querySelector<HTMLButtonElement>(`[data-day="${next}"]:not(:disabled)`)
      ?.focus();
  };

  const navButton =
    'inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-[var(--hud-text)] transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 focus-visible:outline-2 focus-visible:outline-[var(--map-brand)] disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent lg:h-9 lg:w-9 dark:hover:bg-white/10';

  return (
    <Popover
      portal
      open={open}
      onOpenChange={handleOpenChange}
      align="end"
      aria-label={isBn ? 'সংবাদের তারিখ' : 'News date'}
      className="!bg-white p-3 !backdrop-blur-none dark:!bg-slate-900"
      trigger={(triggerProps) => (
        <button
          {...triggerProps}
          ref={(el) => {
            triggerProps.ref.current = el;
            triggerElRef.current = el;
          }}
          type="button"
          data-testid="news-date-trigger"
          aria-label={`${isBn ? 'সংবাদের তারিখ' : 'News date'}: ${triggerLabel(selected, today, language)}`}
          className={cn(
            'inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--hud-border)] px-3 text-[13px] whitespace-nowrap lg:min-h-9',
            'cursor-pointer text-[var(--hud-text)] transition-colors duration-[var(--motion-fast)] select-none',
            'hover:bg-slate-900/5 dark:hover:bg-white/8',
            'focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]'
          )}
        >
          <CalendarDays size={14} aria-hidden="true" className="shrink-0 text-[var(--hud-text-muted)]" />
          <span className="font-semibold tabular-nums">{triggerLabel(selected, today, language)}</span>
          <ChevronDown
            size={14}
            aria-hidden="true"
            className={cn(
              'shrink-0 text-[var(--hud-text-muted)] transition-transform duration-[var(--motion-fast)]',
              open && 'rotate-180'
            )}
          />
        </button>
      )}
    >
      <div data-testid="news-calendar" className="w-[308px] max-w-full lg:w-[252px]">
        <div className="mb-2 flex items-center justify-between">
          <button
            type="button"
            data-testid="news-calendar-prev"
            aria-label={isBn ? 'আগের মাস' : 'Previous month'}
            onClick={() => step(-1)}
            className={navButton}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <div
            aria-live="polite"
            data-testid="news-calendar-month"
            className="text-[13px] font-semibold text-[var(--hud-text)]"
          >
            {monthLabel}
          </div>
          <button
            type="button"
            data-testid="news-calendar-next"
            aria-label={isBn ? 'পরের মাস' : 'Next month'}
            onClick={() => step(1)}
            disabled={atCurrentMonth}
            className={navButton}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-7 text-center" aria-hidden="true">
          {weekdays.map((w) => (
            <div
              key={w}
              className="py-1 text-[11px] font-medium text-[var(--hud-text-muted)]"
            >
              {w}
            </div>
          ))}
        </div>

        <div
          data-testid="news-calendar-grid"
          role="grid"
          aria-label={monthLabel}
          onKeyDown={handleGridKeyDown}
          className="grid grid-cols-7 justify-items-center gap-y-0.5"
        >
          {Array.from({ length: leading }, (_, i) => (
            <span key={`pad-${i}`} aria-hidden="true" />
          ))}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const day = i + 1;
            const iso = toIso(view.y, view.m, day);
            const isSelected = iso === selected;
            const isToday = iso === today;
            const future = iso > today;
            return (
              <button
                key={iso}
                type="button"
                role="gridcell"
                data-day={day}
                data-date={iso}
                data-testid={`news-calendar-day-${iso}`}
                aria-selected={isSelected}
                aria-current={isToday ? 'date' : undefined}
                disabled={future}
                tabIndex={day === stopDay ? 0 : -1}
                onClick={() => pick(iso)}
                className={cn(
                  'relative inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-[13px] tabular-nums transition-colors duration-[var(--motion-fast)] lg:h-9 lg:w-9',
                  'focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]',
                  isSelected
                    ? 'bg-[var(--map-brand)] font-semibold text-white'
                    : 'text-[var(--hud-text)] hover:bg-slate-900/6 dark:hover:bg-white/10',
                  isToday && !isSelected && 'font-semibold ring-1 ring-inset ring-[var(--map-brand)]',
                  future &&
                    'cursor-not-allowed text-[var(--hud-text-muted)] opacity-40 hover:bg-transparent dark:hover:bg-transparent'
                )}
              >
                {digits(day)}
                {isToday && isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1 h-1 w-1 rounded-full bg-white"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-2 flex justify-end border-t border-[var(--hud-border)] pt-2">
          <button
            type="button"
            data-testid="news-calendar-today"
            onClick={() => pick(today)}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-[13px] font-semibold text-[var(--map-brand)] transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 focus-visible:outline-2 focus-visible:outline-[var(--map-brand)] lg:min-h-9 dark:hover:bg-white/10"
          >
            {isBn ? 'আজ' : 'Today'}
          </button>
        </div>
      </div>
    </Popover>
  );
}
