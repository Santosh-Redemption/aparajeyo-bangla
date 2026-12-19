'use client';

import React, { useState } from 'react';
import { ChevronDown, Radio, X } from 'lucide-react';
import type { DevelopingEventSummary } from '@/features/news';
import { Popover } from '@/components/hud/primitives';
import { formatNumber } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import {
  BANNER_CARD_WIDTH,
  BANNER_PILL_BUTTON_CLASS,
  BannerCard,
  BannerPill,
  type BannerLayout,
} from './CriticalAlertBanner';

export interface DevelopingEventBannerProps {
  othersOpen?: boolean;
  onOthersOpenChange?: (open: boolean) => void;
  layout?: BannerLayout;
  /** Below 1024px: 44px buttons in the card. */
  touch?: boolean;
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
 * Contract v2.5 Spotlight Developing Event card (a pill on phones) placed with `CriticalAlertBanner`
 * in `MapHudV2`. Visible on `map` and `news` lenses when not already in Event Story Mode.
 */
export default function DevelopingEventBanner({
  othersOpen,
  onOthersOpenChange,
  layout = 'card',
  touch = false,
}: DevelopingEventBannerProps) {
  const language = useMapStore((s) => s.language);
  const lens = useMapStore((s) => s.lens);
  const developingEvents = useMapStore((s) => s.developingEvents);
  const activeDevelopingEventId = useMapStore((s) => s.activeDevelopingEventId);
  const enterDevelopingEvent = useMapStore((s) => s.enterDevelopingEvent);
  const [dismissedId, setDismissedId] = useState<string | null>(null);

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

  const isPill = layout === 'pill';
  const updatesText = isBn ? 'আপডেট' : 'updates';
  const dismissLabel = isBn ? 'বন্ধ করুন' : 'Dismiss';
  const handleDismiss = () => {
    onOthersOpenChange?.(false);
    setDismissedId(spotlight.id);
  };

  const meta = (
    <span className="flex min-w-0 items-center gap-1 text-[11px] leading-4">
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
      onOpenChange={onOthersOpenChange}
      align="start"
      side="bottom"
      disableEscapeKey
      aria-label={isBn ? 'অন্যান্য চলমান ঘটনা' : 'Other developing events'}
      trigger={(triggerProps) => (
        <button
          {...triggerProps}
          type="button"
          data-testid="developing-event-others-toggle"
          aria-label={
            isPill || touch
              ? `${isBn ? 'অন্যান্য চলমান ঘটনা' : 'Other developing events'} (${othersCount})`
              : undefined
          }
          className={
            isPill
              ? cn(BANNER_PILL_BUTTON_CLASS, 'w-11')
              : cn(
                  'relative z-10 inline-flex shrink-0 items-center justify-center gap-0.5 rounded-[8px] px-1 text-[11px] font-medium whitespace-nowrap',
                  touch ? 'h-11 min-w-11' : 'h-7',
                  'text-[var(--hud-text-muted)] hover:text-[var(--hud-text)] hover:bg-slate-900/6 dark:hover:bg-white/10',
                  'transition-colors duration-[var(--motion-fast)] cursor-pointer tabular-nums',
                  'focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]'
                )
          }
        >
          {!isPill && (
            <span>
              {touch ? `+${othersCount}` : `${isBn ? 'অন্যান্য' : 'Other'} (${othersCount})`}
            </span>
          )}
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
      {/* The pill has room for one trailing control, so its dismiss button sits under the list */}
      {isPill && (
        <button
          type="button"
          data-testid="developing-event-banner-close"
          onClick={handleDismiss}
          className={cn(
            'mt-1 flex h-11 w-full items-center gap-2 border-t border-[var(--hud-border)] px-2.5 text-xs font-semibold',
            'text-[var(--hud-text-muted)] hover:bg-slate-900/6 hover:text-[var(--hud-text)] dark:hover:bg-white/10 cursor-pointer',
            'focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]'
          )}
        >
          <X size={14} aria-hidden="true" />
          {isBn ? 'চলমান ঘটনা লুকান' : 'Hide developing events'}
        </button>
      )}
    </Popover>
  );

  return (
    <div
      data-hud-zone="developing-event-banner"
      data-testid="developing-event-banner"
      className={cn('pointer-events-auto', !isPill && BANNER_CARD_WIDTH)}
    >
      {isPill ? (
        <BannerPill
          icon={
            <Radio
              size={16}
              aria-hidden="true"
              className={cn(
                'shrink-0',
                isCrisis ? 'text-[#b91c1c] dark:text-red-300' : 'text-[#1d4ed8] dark:text-blue-300'
              )}
            />
          }
          label={isBn ? 'চলমান' : 'Developing'}
          count={others.length > 0 ? othersCount : null}
          description={`${title} (${daysText}, ${updateCount} ${updatesText})`}
          viewTestId="developing-event-track"
          onView={() => enterDevelopingEvent(spotlight.id)}
          action={
            othersMenu || (
              <button
                type="button"
                data-testid="developing-event-banner-close"
                onClick={handleDismiss}
                aria-label={dismissLabel}
                className={cn(BANNER_PILL_BUTTON_CLASS, 'w-11')}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )
          }
        />
      ) : (
        <BannerCard
          touch={touch}
          meta={meta}
          title={title}
          viewLabel={`${isBn ? 'ইভেন্ট দেখুন' : 'Track Event'}: ${title} (${daysText}, ${updateCount} ${updatesText})`}
          viewTestId="developing-event-track"
          onView={() => enterDevelopingEvent(spotlight.id)}
          action={othersMenu}
          dismissLabel={dismissLabel}
          dismissTestId="developing-event-banner-close"
          onDismiss={handleDismiss}
        />
      )}
    </div>
  );
}
