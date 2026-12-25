'use client';

import React from 'react';
import { Radio, X } from 'lucide-react';
import { HudSurface, IconButton, Popover } from '@/components/hud/primitives';
import { formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import {
  DevelopingEventRow,
  formatDevelopingTriggerAriaLabel,
  getDevelopingTierLabel,
  orderDevelopingEvents,
  useActiveDevelopingEvents,
} from './DevelopingEventsSection';

export interface DevelopingMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isMobile?: boolean;
}

/**
 * Detached left-rail trigger for active developing events, mounted directly above `MapControls`.
 * Opens straight to the expanded event list (one click, no nested accordion) and stays hidden when
 * no developing events are active. Static indicators only (no pulsing animation).
 */
export default function DevelopingMenu({
  open,
  onOpenChange,
  isMobile = false,
}: DevelopingMenuProps) {
  const language = useMapStore((s) => s.language);
  const activeId = useMapStore((s) => s.activeDevelopingEventId);
  const enterDevelopingEvent = useMapStore((s) => s.enterDevelopingEvent);
  const events = useActiveDevelopingEvents();

  const ordered = orderDevelopingEvents(events, activeId);
  if (!ordered) return null;

  const { lead, others } = ordered;
  const isBn = language === 'bn';
  const count = formatNumber(events.length, language);
  const isActive = open || activeId !== null;
  const triggerLabel = formatDevelopingTriggerAriaLabel(events.length, language);
  const titleLabel = isBn ? 'চলমান ঘটনা' : 'Developing';

  const handleOpenEvent = (id: string) => {
    // The chosen row unmounts with the popover. Focus the trigger first so closing
    // DevelopingEventDrawer returns focus here cleanly.
    document
      .querySelector<HTMLElement>('[data-testid="developing-menu-toggle"]')
      ?.focus({ preventScroll: true });
    onOpenChange(false);
    enterDevelopingEvent(id);
  };

  return (
    <HudSurface
      className={cn(
        'relative flex items-center justify-center p-1 md:[--radius-hud-control:6px]',
        'max-md:p-0',
        isActive
          ? 'border-[#b91c1c] dark:border-[#f87171]'
          : 'border-[#b91c1c]/35 dark:border-[#f87171]/40'
      )}
    >
      <Popover
        open={open}
        onOpenChange={onOpenChange}
        side="right"
        align="start"
        disableEscapeKey
        portal
        centered={isMobile}
        aria-label={triggerLabel}
        className={
          isMobile
            ? 'w-[calc(100vw-24px)] max-w-[340px] max-h-[min(68dvh,520px)] overscroll-contain p-0'
            : 'w-[320px] max-w-[calc(100vw-88px)] p-3'
        }
        trigger={(triggerProps) => (
          <IconButton
            {...triggerProps}
            data-testid="developing-menu-toggle"
            aria-label={triggerLabel}
            tooltip={triggerLabel}
            tooltipSide="right"
            active={isActive}
            className={cn(
              'relative',
              'md:h-9 md:min-h-9 md:w-9 md:min-w-9 md:[&>svg]:size-4',
              'max-md:h-[38px] max-md:min-h-[38px] max-md:w-9 max-md:min-w-9 max-md:before:absolute max-md:before:-inset-y-[3px] max-md:before:-inset-x-1 max-md:before:content-[\'\'] max-md:[&>svg]:size-[17px]',
              isActive
                ? 'bg-[#b91c1c] text-white hover:bg-[#991b1b] dark:bg-[#f87171] dark:text-slate-950 dark:hover:bg-[#fca5a5]'
                : 'text-[#b91c1c] hover:bg-[#b91c1c]/10 dark:text-red-300 dark:hover:bg-red-300/15'
            )}
          >
            <Radio size={18} aria-hidden="true" />
            <span
              data-testid="developing-menu-badge"
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute -top-1 -right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1',
                'text-[10px] font-bold leading-none tabular-nums ring-2',
                isActive
                  ? 'bg-[var(--hud-solid)] text-[#b91c1c] ring-[#b91c1c] dark:text-red-300 dark:ring-[#f87171]'
                  : 'bg-[#b91c1c] text-white ring-[var(--hud-solid)] dark:bg-[#f87171] dark:text-slate-950'
              )}
            >
              {count}
            </span>
          </IconButton>
        )}
      >
        <div
          data-testid="developing-menu-popover"
          className={cn('flex flex-col gap-2', isMobile && 'px-3 pb-3')}
        >
          <div
            className={cn(
              'flex items-center justify-between gap-2 px-1',
              isMobile &&
                'sticky top-0 z-10 -mx-3 border-b border-[var(--hud-border)] bg-[var(--hud-solid)] pr-1 pl-4'
            )}
          >
            <div className="flex min-w-0 items-center gap-2">
              <Radio
                size={15}
                aria-hidden="true"
                className="shrink-0 text-[#b91c1c] dark:text-red-300"
              />
              <h2
                data-testid="developing-menu-count"
                className="truncate text-sm font-semibold text-[var(--hud-text)] tabular-nums"
              >
                {titleLabel} ({count})
              </h2>
              <span className="shrink-0 rounded-full bg-[#b91c1c]/10 px-2 py-0.5 text-xs font-semibold text-[#b91c1c] tabular-nums dark:bg-red-300/15 dark:text-red-300">
                {getDevelopingTierLabel(lead, isBn)}
              </span>
            </div>
            {isMobile && (
              <button
                type="button"
                data-testid="developing-menu-close"
                onClick={() => onOpenChange(false)}
                aria-label={t('panel.close', language)}
                className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--hud-text-muted)] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[var(--map-brand)]"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>

          <ul
            id="developing-events-list"
            className="custom-scrollbar flex max-h-[min(46dvh,20rem)] flex-col divide-y divide-[var(--hud-border)] overflow-y-auto overscroll-contain"
          >
            <li className="py-0.5">
              <DevelopingEventRow
                event={lead}
                active={lead.id === activeId}
                testId="developing-event-track"
                onOpen={() => handleOpenEvent(lead.id)}
              />
            </li>
            {others.map((event) => (
              <li key={event.id} className="py-0.5">
                <DevelopingEventRow
                  event={event}
                  active={false}
                  testId={`developing-event-other-${event.id}`}
                  onOpen={() => handleOpenEvent(event.id)}
                />
              </li>
            ))}
          </ul>
        </div>
      </Popover>
    </HudSurface>
  );
}
