'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Radio } from 'lucide-react';
import type { DevelopingEventSummary } from '@/features/news';
import { formatNumber } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import type { Language } from '@/types';
import { cn } from '@/lib/utils';

export interface DevelopingEventsSectionProps {
  /** Called just before an event opens, so the host can close the menu and take focus back. */
  onOpenEvent: () => void;
}

/** Active developing events, the spotlight first. */
export function useActiveDevelopingEvents(): DevelopingEventSummary[] {
  const { spotlight, others } = useMapStore((s) => s.developingEvents);
  return spotlight ? [spotlight, ...others] : others;
}

export function getDevelopingTierLabel(event: DevelopingEventSummary, isBn: boolean): string {
  if (event.sensitivity_tier !== 'crisis') return isBn ? 'আলোচিত' : 'Trending';
  if (event.status === 'monitoring') return isBn ? 'নজরদারি' : 'Monitoring';
  return isBn ? 'চলমান সংকট' : 'Crisis';
}

export function orderDevelopingEvents(
  events: readonly DevelopingEventSummary[],
  activeId: string | null
): { lead: DevelopingEventSummary; others: DevelopingEventSummary[] } | null {
  if (events.length === 0) return null;
  const lead = events.find((event) => event.id === activeId) ?? events[0];
  const others = events.filter((event) => event !== lead);
  return { lead, others };
}

export function formatDevelopingTriggerAriaLabel(count: number, language: Language): string {
  const n = formatNumber(count, language);
  return language === 'bn' ? `চলমান ঘটনা (${n})` : `Developing events (${n})`;
}

export function DevelopingEventRow({
  event,
  active,
  testId,
  onOpen,
}: {
  event: DevelopingEventSummary;
  active: boolean;
  testId: string;
  onOpen: () => void;
}) {
  const language = useMapStore((s) => s.language);
  const isBn = language === 'bn';
  const isCrisis = event.sensitivity_tier === 'crisis';
  const days = formatNumber(event.distinct_bst_days, language);
  const updates = formatNumber(event.cluster_count, language);
  return (
    <button
      type="button"
      data-testid={testId}
      aria-current={active || undefined}
      onClick={onOpen}
      className={cn(
        'group/event flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-[var(--radius-hud-control)] px-2 py-1.5 text-left',
        'transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 dark:hover:bg-white/10',
        'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--map-brand)]',
        active && 'bg-[var(--map-brand)]/10'
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-1 text-[11px] leading-4 text-[var(--hud-text-muted)] tabular-nums">
          <span
            className={cn(
              'font-semibold',
              isCrisis ? 'text-[#b91c1c] dark:text-red-300' : 'text-[#1d4ed8] dark:text-blue-300'
            )}
          >
            {getDevelopingTierLabel(event, isBn)}
          </span>
          <span className="truncate">
            {isBn ? `· দিন ${days} · ${updates} আপডেট` : `· Day ${days} · ${updates} updates`}
          </span>
        </span>
        <span className="line-clamp-2 text-[13px] leading-[1.4] font-semibold text-[var(--hud-text)]">
          {isBn ? event.title_bn || event.title_en : event.title_en || event.title_bn}
        </span>
      </span>
      <ChevronRight
        size={14}
        aria-hidden="true"
        className="shrink-0 text-[var(--hud-text-muted)] transition-transform duration-[var(--motion-fast)] group-hover/event:translate-x-0.5"
      />
    </button>
  );
}

/**
 * Developing events inside the Layers menu: a collapsed row with the active count that opens the
 * list, the open event (or the spotlight) first. Choosing an event opens its tracker, or switches to it.
 */
export default function DevelopingEventsSection({ onOpenEvent }: DevelopingEventsSectionProps) {
  const language = useMapStore((s) => s.language);
  const activeId = useMapStore((s) => s.activeDevelopingEventId);
  const enterDevelopingEvent = useMapStore((s) => s.enterDevelopingEvent);
  const events = useActiveDevelopingEvents();
  const [expanded, setExpanded] = useState(false);

  const ordered = orderDevelopingEvents(events, activeId);
  if (!ordered) return null;

  const isBn = language === 'bn';
  const { lead, others } = ordered;
  const count = formatNumber(events.length, language);
  const open = (id: string) => {
    onOpenEvent();
    enterDevelopingEvent(id);
  };

  return (
    <section
      data-testid="layers-developing"
      aria-labelledby="layers-developing-title"
      className="flex flex-col"
    >
      <h3 id="layers-developing-title" className="m-0">
        <button
          type="button"
          data-testid="layers-developing-toggle"
          aria-expanded={expanded}
          aria-controls="layers-developing-list"
          onClick={() => setExpanded((prev) => !prev)}
          className={cn(
            'flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-[var(--radius-hud-control)] px-1 text-left text-sm font-medium text-[var(--hud-text)]',
            'transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 dark:hover:bg-white/10',
            'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--map-brand)]'
          )}
        >
          <Radio size={16} aria-hidden="true" className="shrink-0 text-[#b91c1c] dark:text-red-300" />
          <span data-testid="layers-developing-count" className="min-w-0 flex-1 truncate tabular-nums">
            {isBn ? 'চলমান ঘটনা' : 'Developing'} ({count})
          </span>
          <span className="shrink-0 rounded-full bg-[#b91c1c]/10 px-2 py-0.5 text-xs font-semibold text-[#b91c1c] tabular-nums dark:bg-red-300/15 dark:text-red-300">
            {getDevelopingTierLabel(lead, isBn)}
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={cn(
              'shrink-0 text-[var(--hud-text-muted)] transition-transform duration-[var(--motion-fast)]',
              expanded && 'rotate-180'
            )}
          />
        </button>
      </h3>

      {expanded && (
        <ul
          id="layers-developing-list"
          className="custom-scrollbar flex max-h-[min(40dvh,16rem)] flex-col divide-y divide-[var(--hud-border)] overflow-y-auto overscroll-contain"
        >
          <li className="py-0.5">
            <DevelopingEventRow
              event={lead}
              active={lead.id === activeId}
              testId="developing-event-track"
              onOpen={() => open(lead.id)}
            />
          </li>
          {others.map((event) => (
            <li key={event.id} className="py-0.5">
              <DevelopingEventRow
                event={event}
                active={false}
                testId={`developing-event-other-${event.id}`}
                onOpen={() => open(event.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
