'use client';

import React, { useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { DevelopingEventSummary } from '@/features/news';
import { Popover } from '@/components/hud/primitives';
import { formatNumber } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import { BANNER_CARD_COMPACT, BANNER_CARD_WIDE, BannerCard } from './CriticalAlertBanner';

/** Width of the other-events list with its padding and a screen-edge gap. */
const OTHERS_LIST_WIDTH_PX = 360;

export interface DevelopingEventBannerProps {
  othersOpen?: boolean;
  onOthersOpenChange?: (open: boolean) => void;
  /** Below 1024px: 44px buttons beside the text. */
  compact?: boolean;
}

function getTierBadgeLabel(
  event: DevelopingEventSummary,
  isBn: boolean
): string {
  if (event.sensitivity_tier === 'crisis') {
    if (event.status === 'monitoring') {
      return isBn ? 'নজরদারি' : 'Monitoring';
    }
    return isBn ? 'চলমান সংকট' : 'Developing';
  }
  return isBn ? 'আলোচিত' : 'Trending';
}

/**
 * Contract v2.5 Spotlight Developing Event card placed with `CriticalAlertBanner`
 * in `MapHudV2`. Visible on `map` and `news` lenses when not already in Event Story Mode.
 */
export default function DevelopingEventBanner({
  othersOpen,
  onOthersOpenChange,
  compact = false,
}: DevelopingEventBannerProps) {
  const language = useMapStore((s) => s.language);
  const lens = useMapStore((s) => s.lens);
  const developingEvents = useMapStore((s) => s.developingEvents);
  const activeDevelopingEventId = useMapStore((s) => s.activeDevelopingEventId);
  const enterDevelopingEvent = useMapStore((s) => s.enterDevelopingEvent);
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const [othersAlign, setOthersAlign] = useState<'start' | 'end'>('end');
  const cardRef = useRef<HTMLDivElement>(null);

  const spotlight = developingEvents.spotlight;
  if (
    !spotlight ||
    dismissedId === spotlight.id ||
    activeDevelopingEventId !== null ||
    (lens !== 'map' && lens !== 'news')
  ) {
    return null;
  }

  const isBn = language === 'bn';
  const isCrisis = spotlight.sensitivity_tier === 'crisis';
  const title = isBn
    ? spotlight.title_bn || spotlight.title_en
    : spotlight.title_en || spotlight.title_bn;
  const tierBadgeClass = isCrisis
    ? 'bg-red-500/12 text-[#b91c1c] dark:bg-red-400/15 dark:text-red-300'
    : 'bg-blue-500/12 text-[#1d4ed8] dark:bg-blue-400/15 dark:text-blue-300';
  const daysText = isBn
    ? `দিন ${formatNumber(spotlight.distinct_bst_days, 'bn')}`
    : `Day ${spotlight.distinct_bst_days}`;
  const updateCount = formatNumber(spotlight.cluster_count, language);
  const others = developingEvents.others;
  const othersCount = formatNumber(others.length, language);

  const handleOthersOpenChange = (next: boolean) => {
    // A card at the left edge has no room for a list that opens leftwards
    const right = cardRef.current?.getBoundingClientRect().right ?? Infinity;
    if (next) setOthersAlign(!compact && right < OTHERS_LIST_WIDTH_PX ? 'start' : 'end');
    onOthersOpenChange?.(next);
  };

  const meta = (
    <span className={cn('flex min-w-0 items-center leading-4', compact ? 'gap-1.5 text-xs' : 'gap-1 text-[11px]')}>
      <span className={cn('shrink-0 rounded-[6px] px-1.5 font-semibold', tierBadgeClass)}>
        {getTierBadgeLabel(spotlight, isBn)}
      </span>
      <span className="min-w-0 truncate font-medium text-[var(--hud-text-muted)] tabular-nums">
        {daysText} · {updateCount}
      </span>
    </span>
  );

  const othersMenu = others.length > 0 && (
    <Popover
      open={othersOpen}
      onOpenChange={handleOthersOpenChange}
      align={othersAlign}
      side="bottom"
      disableEscapeKey
      aria-label={isBn ? 'অন্যান্য চলমান ঘটনা' : 'Other developing events'}
      trigger={(triggerProps) => (
        <button
          {...triggerProps}
          type="button"
          data-testid="developing-event-others-toggle"
          aria-label={
            compact
              ? `+${othersCount} ${isBn ? 'অন্যান্য চলমান ঘটনা' : 'other developing events'}`
              : undefined
          }
          className={cn(
            'inline-flex shrink-0 items-center justify-center gap-0.5 rounded-[8px] font-medium whitespace-nowrap',
            compact ? 'h-11 min-w-11 px-1.5 text-xs' : 'h-7 px-1 text-[11px]',
            'text-[var(--hud-text-muted)] hover:text-[var(--hud-text)] hover:bg-slate-900/6 dark:hover:bg-white/10',
            'transition-colors duration-[var(--motion-fast)] cursor-pointer tabular-nums',
            'focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]'
          )}
        >
          <span>
            {compact ? `+${othersCount}` : `${isBn ? 'অন্যান্য' : 'Other'} (${othersCount})`}
          </span>
          <ChevronDown size={13} aria-hidden="true" />
        </button>
      )}
    >
      <div className="custom-scrollbar flex max-h-[min(60dvh,26rem)] w-[290px] max-w-[calc(100vw-100px)] flex-col gap-1 overflow-y-auto">
        {others.map((ev) => {
          const evTitle = isBn
            ? ev.title_bn || ev.title_en
            : ev.title_en || ev.title_bn;
          const evDays = isBn
            ? `দিন ${formatNumber(ev.distinct_bst_days, 'bn')}`
            : `Day ${ev.distinct_bst_days}`;
          const evUpdates = isBn
            ? `${formatNumber(ev.cluster_count, 'bn')} আপডেট`
            : `${ev.cluster_count} Updates`;
          const evCrisis = ev.sensitivity_tier === 'crisis';

          return (
            <button
              key={ev.id}
              type="button"
              data-testid={`developing-event-other-${ev.id}`}
              onClick={() => {
                onOthersOpenChange?.(false);
                enterDevelopingEvent(ev.id);
              }}
              className={cn(
                'flex w-full flex-col gap-0.5 rounded-[8px] px-2.5 py-2 text-left',
                'hover:bg-slate-900/6 dark:hover:bg-white/10 transition-colors duration-[var(--motion-fast)] cursor-pointer',
                'focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]'
              )}
            >
              <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                <span
                  className={cn(
                    'inline-block h-2 w-2 rounded-full shrink-0',
                    evCrisis ? 'bg-[#d93829]' : 'bg-[#2563eb]'
                  )}
                  aria-hidden="true"
                />
                <span className="text-[var(--hud-text-muted)]">
                  {getTierBadgeLabel(ev, isBn)}
                </span>
                <span className="text-[var(--hud-text-muted)] tabular-nums">
                  · {evDays} · {evUpdates}
                </span>
              </div>
              <span className="line-clamp-2 text-xs font-medium text-[var(--hud-text)]">
                {evTitle}
              </span>
            </button>
          );
        })}
      </div>
    </Popover>
  );

  return (
    <div
      ref={cardRef}
      data-hud-zone="developing-event-banner"
      data-testid="developing-event-banner"
      className={cn('pointer-events-auto', compact ? BANNER_CARD_COMPACT : BANNER_CARD_WIDE)}
    >
      <BannerCard
        compact={compact}
        meta={meta}
        title={title}
        viewLabel={`${isBn ? 'ইভেন্ট দেখুন' : 'Track Event'}: ${title} (${daysText}, ${updateCount} ${isBn ? 'আপডেট' : 'updates'})`}
        viewTestId="developing-event-track"
        onView={() => enterDevelopingEvent(spotlight.id)}
        action={othersMenu}
        dismissLabel={isBn ? 'বন্ধ করুন' : 'Dismiss'}
        dismissTestId="developing-event-banner-close"
        onDismiss={() => {
          onOthersOpenChange?.(false);
          setDismissedId(spotlight.id);
        }}
      />
    </div>
  );
}
