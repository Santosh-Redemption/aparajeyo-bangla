'use client';

import React, { useState } from 'react';
import { ChevronDown, Radio, X } from 'lucide-react';
import type { DevelopingEventSummary } from '@/features/news';
import { HudSurface, Popover } from '@/components/hud/primitives';
import { formatNumber } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';

export interface DevelopingEventBannerProps {
  othersOpen?: boolean;
  onOthersOpenChange?: (open: boolean) => void;
  /** Below 768px: the two-line headline is the track control; other buttons are 44px. */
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
 * Contract v2.5 Spotlight Developing Event Banner placed under `CriticalAlertBanner`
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
  const updatesText = isBn
    ? `${formatNumber(spotlight.cluster_count, 'bn')} আপডেট`
    : `${spotlight.cluster_count} Updates`;

  return (
    <div
      data-hud-zone="developing-event-banner"
      data-testid="developing-event-banner"
      className="pointer-events-auto w-full sm:max-w-[580px]"
    >
      <HudSurface
        className={cn(
          'flex min-h-[42px] items-center',
          compact ? 'gap-1 py-1 pr-1 pl-3' : 'gap-2 px-3 py-1.5'
        )}
        style={{ borderRadius: 'var(--radius-hud-control)' }}
      >
        {compact ? (
          <button
            type="button"
            data-testid="developing-event-track"
            onClick={() => enterDevelopingEvent(spotlight.id)}
            className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center rounded-[8px] text-left focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
          >
            <span className="line-clamp-2 text-sm leading-[1.45] font-semibold text-[var(--hud-text)]">
              <span className={cn('mr-1.5 rounded-[6px] px-1.5 text-xs', tierBadgeClass)}>
                {getTierBadgeLabel(spotlight, isBn)}
              </span>
              {title}
            </span>
          </button>
        ) : (
          <>
            <span
              className={cn(
                'inline-flex shrink-0 items-center gap-1 rounded-[6px] px-2 py-0.5 text-[11px] font-semibold',
                tierBadgeClass
              )}
            >
              <Radio size={11} className="hidden sm:inline shrink-0" aria-hidden="true" />
              <span>{getTierBadgeLabel(spotlight, isBn)}</span>
            </span>

            <div className="min-w-0 flex-1 flex items-center gap-1.5 text-[13px]">
              <span className="min-w-0 truncate font-semibold text-[var(--hud-text)]">
                {title}
              </span>
              <span className="hidden sm:inline shrink-0 text-xs text-[var(--hud-text-muted)] tabular-nums">
                · {daysText} · {updatesText}
              </span>
            </div>
          </>
        )}

        <div className={cn('flex shrink-0 items-center', compact ? 'gap-0' : 'gap-1.5')}>
          {!compact && (
            <button
              type="button"
              data-testid="developing-event-track"
              onClick={() => enterDevelopingEvent(spotlight.id)}
              className={cn(
                'inline-flex h-7 shrink-0 items-center justify-center rounded-[8px] px-2.5 text-xs font-semibold text-white',
                'transition-colors duration-[var(--motion-fast)] cursor-pointer',
                isCrisis
                  ? 'bg-[#b91c1c] hover:bg-[#991b1b]'
                  : 'bg-[#1d4ed8] hover:bg-[#1e40af]',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]'
            )}
          >
            <span className="sm:hidden">{isBn ? 'দেখুন' : 'Track'}</span>
            <span className="hidden sm:inline">{isBn ? 'ইভেন্ট দেখুন' : 'Track Event'}</span>
          </button>
          )}

          {developingEvents.others.length > 0 && (
            <Popover
              open={othersOpen}
              onOpenChange={onOthersOpenChange}
              align="end"
              side="bottom"
              disableEscapeKey
              aria-label={isBn ? 'অন্যান্য চলমান ঘটনা' : 'Other developing events'}
              trigger={(triggerProps) => (
                <button
                  {...triggerProps}
                  type="button"
                  data-testid="developing-event-others-toggle"
                  className={cn(
                    'inline-flex shrink-0 items-center justify-center gap-1 rounded-[8px] border text-xs font-medium',
                    compact ? 'h-11 min-w-11 px-1.5' : 'h-7 px-2',
                    'border-[var(--hud-border)] text-[var(--hud-text)] hover:bg-slate-900/6 dark:hover:bg-white/10',
                    'transition-colors duration-[var(--motion-fast)] cursor-pointer tabular-nums',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]'
                  )}
                >
                  <span className="sm:hidden">
                    {isBn
                      ? `+${formatNumber(developingEvents.others.length, 'bn')}`
                      : `+${developingEvents.others.length}`}
                  </span>
                  <span className="hidden sm:inline">
                    {isBn
                      ? `অন্যান্য (${formatNumber(developingEvents.others.length, 'bn')})`
                      : `Other (${developingEvents.others.length})`}
                  </span>
                  <ChevronDown size={13} aria-hidden="true" />
                </button>
              )}
            >
            <div className="flex w-[290px] max-w-[82vw] flex-col gap-1">
              {developingEvents.others.map((ev) => {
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
        )}

        <button
          type="button"
          data-testid="developing-event-banner-close"
          aria-label={isBn ? 'বন্ধ করুন' : 'Dismiss'}
          onClick={() => {
            onOthersOpenChange?.(false);
            setDismissedId(spotlight.id);
          }}
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-[8px] text-[var(--hud-text-muted)] hover:bg-slate-900/6 dark:hover:bg-white/10 hover:text-[var(--hud-text)] transition-colors duration-[var(--motion-fast)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]',
            compact ? 'h-11 w-11' : 'h-7 w-7'
          )}
        >
          <X size={14} aria-hidden="true" />
        </button>
        </div>
      </HudSurface>
    </div>
  );
}
