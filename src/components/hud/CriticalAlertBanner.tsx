'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, X } from 'lucide-react';
import type { DataSourceStatus } from '@/config/dataStatus';
import { getNewsService } from '@/services/newsClient';
import { track } from '@/lib/analytics';
import {
  SEVERITY_GLYPH,
  dismissAlertId,
  extractEventIdFromAlert,
  getEscalatedCriticalAlert,
  getEscalatedOfficialAlert,
  readDismissedAlertIds,
  shouldSuppressCriticalAlertForSpotlight,
} from '@/lib/alerts';
import { t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { HudSurface } from '@/components/hud/primitives';
import type { PriorityIssue } from '@/types';
import { cn } from '@/lib/utils';

/** Stacked card: as wide as the column allows, up to the width left beside the tablet panel. */
export const BANNER_CARD_COMPACT = 'w-full sm:max-w-[364px]';
/** Side-by-side card: two and their gap fit beside the 400px panel at 1024px. */
export const BANNER_CARD_WIDE = 'flex w-[280px] shrink-0';

export interface BannerCardProps {
  /** Stacked layout with 44px buttons beside the text. Otherwise the buttons share the tag row. */
  compact: boolean;
  /** Tag row above the headline. */
  meta: React.ReactNode;
  title: string;
  /** Accessible name of the card's main button. It must contain `title`. */
  viewLabel: string;
  viewTestId: string;
  onView: () => void;
  /** Extra control before the dismiss button. */
  action?: React.ReactNode;
  dismissLabel: string;
  dismissTestId: string;
  onDismiss: () => void;
}

/**
 * Card shared by the alert and developing-event banners. The headline button's `::after` covers the
 * whole card, so a click anywhere opens it; the other buttons sit above that layer.
 */
export function BannerCard({
  compact,
  meta,
  title,
  viewLabel,
  viewTestId,
  onView,
  action,
  dismissLabel,
  dismissTestId,
  onDismiss,
}: BannerCardProps) {
  const viewButton = (
    <button
      type="button"
      data-testid={viewTestId}
      aria-label={viewLabel}
      onClick={onView}
      className={cn(
        'group/view flex min-w-0 cursor-pointer text-left focus-visible:outline-none',
        'after:absolute after:inset-0 after:rounded-[inherit] after:content-[""]',
        'after:transition-colors after:duration-[var(--motion-fast)]',
        'hover:after:bg-slate-900/4 dark:hover:after:bg-white/6',
        'focus-visible:after:outline-2 focus-visible:after:outline-[var(--map-brand)]',
        compact ? 'min-h-11 flex-1 flex-col justify-center gap-0.5 [@media(max-height:699px)]:gap-0' : 'w-full items-end gap-1'
      )}
    >
      {compact && meta}
      <span
        data-banner-headline=""
        className={cn(
          'line-clamp-2 min-w-0 leading-[1.45] font-semibold text-[var(--hud-text)]',
          compact ? 'text-sm' : 'flex-1 self-start text-[13px]'
        )}
      >
        {title}
      </span>
      {!compact && (
        <ChevronRight
          size={14}
          aria-hidden="true"
          className="mb-0.5 shrink-0 text-[var(--hud-text-muted)] transition-transform duration-[var(--motion-fast)] group-hover/view:translate-x-0.5 group-hover/view:text-[var(--hud-text)]"
        />
      )}
    </button>
  );

  const controls = (
    <div className="relative z-10 flex shrink-0 items-center gap-0.5">
      {action}
      <button
        type="button"
        data-testid={dismissTestId}
        onClick={onDismiss}
        aria-label={dismissLabel}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-[8px]',
          compact ? 'h-11 w-11' : 'h-7 w-7',
          'text-[var(--hud-text-muted)] hover:text-[var(--hud-text)] hover:bg-slate-900/6 dark:hover:bg-white/10',
          'transition-colors duration-[var(--motion-fast)] cursor-pointer',
          'focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]'
        )}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <HudSurface
      className={cn(
        'relative flex w-full',
        // Short phones have no spare height above the event drawer (68dvh)
        compact
          ? 'items-center gap-1 py-1 pr-1 pl-3 [@media(max-height:699px)]:py-0'
          : 'flex-col gap-0.5 pt-1 pr-1.5 pb-2 pl-3'
      )}
      style={{ borderRadius: 'var(--radius-hud-control)' }}
    >
      {compact ? (
        <>
          {viewButton}
          {controls}
        </>
      ) : (
        <>
          <div className="flex items-center justify-between gap-1">
            {meta}
            {controls}
          </div>
          {viewButton}
        </>
      )}
    </HudSurface>
  );
}

export interface CriticalAlertBannerProps {
  issues: readonly PriorityIssue[];
  alertsStatus: DataSourceStatus;
  /** Below 1024px: 44px buttons beside the text. */
  compact?: boolean;
}

/**
 * Static critical escalation card placed under search (SPEC.md §2.4, §2.6).
 * Only renders when `alertsStatus === 'live'` and an active Critical alert exists.
 * Dismissible per alert id for the tab session (`sessionStorage`) and announced once via `aria-live="polite"`.
 */
export default function CriticalAlertBanner({
  issues,
  alertsStatus,
  compact = false,
}: CriticalAlertBannerProps) {
  const language = useMapStore((s) => s.language);
  const lens = useMapStore((s) => s.lens);
  const setOverlay = useMapStore((s) => s.setOverlay);
  const selectDistrict = useMapStore((s) => s.selectDistrict);
  const alertsList = useMapStore((s) => s.alertsList);
  const alertsStoreStatus = useMapStore((s) => s.alertsStatus);
  const openAlertDetail = useMapStore((s) => s.openAlertDetail);
  const developingEvents = useMapStore((s) => s.developingEvents);
  const activeDevelopingEventId = useMapStore((s) => s.activeDevelopingEventId);
  const enterDevelopingEvent = useMapStore((s) => s.enterDevelopingEvent);

  const hasLiveNewsApi = getNewsService() !== null && alertsStatus === 'live';

  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() =>
    readDismissedAlertIds()
  );

  const escalatedLegacy = useMemo(
    () => (hasLiveNewsApi ? null : getEscalatedCriticalAlert(issues, alertsStatus)),
    [hasLiveNewsApi, issues, alertsStatus]
  );

  const escalatedOfficial = useMemo(
    () =>
      hasLiveNewsApi && !alertsStoreStatus.unsupported
        ? getEscalatedOfficialAlert(alertsList, alertsStatus)
        : null,
    [hasLiveNewsApi, alertsStoreStatus.unsupported, alertsList, alertsStatus]
  );

  const lastShownAlertIdRef = useRef<string | null>(null);
  const suppressedByDevelopingSpotlight = shouldSuppressCriticalAlertForSpotlight({
    lens,
    spotlightEventId: developingEvents.spotlight?.id ?? null,
    activeDevelopingEventId,
    leadAlert: escalatedOfficial?.leadAlert ?? null,
  });
  const leadId = hasLiveNewsApi
    ? escalatedOfficial?.leadAlert.id ?? null
    : escalatedLegacy?.leadAlert.id ?? null;
  const isVisible = Boolean(
    leadId && !dismissedIds.has(leadId) && !suppressedByDevelopingSpotlight
  );

  useEffect(() => {
    if (!isVisible || !leadId) return;
    if (lastShownAlertIdRef.current === leadId) return;
    lastShownAlertIdRef.current = leadId;
    track('alert_banner_shown', { severity: 'Critical' });
  }, [isVisible, leadId]);

  if (!leadId || dismissedIds.has(leadId) || suppressedByDevelopingSpotlight) return null;

  const isBn = language === 'bn';
  const title = escalatedOfficial
    ? isBn
      ? escalatedOfficial.leadAlert.headline_bn || escalatedOfficial.leadAlert.headline_en
      : escalatedOfficial.leadAlert.headline_en || escalatedOfficial.leadAlert.headline_bn
    : escalatedLegacy
      ? isBn
        ? escalatedLegacy.leadAlert.titleBn
        : escalatedLegacy.leadAlert.title
      : '';

  const districtCount = escalatedOfficial
    ? escalatedOfficial.districtCount
    : escalatedLegacy?.districtCount ?? 0;

  const districtText =
    escalatedOfficial && districtCount === 0
      ? isBn
        ? 'জাতীয়'
        : 'National'
      : districtCount === 1
        ? t('alerts.bannerDistrictSingular', language, { n: districtCount })
        : t('alerts.bannerDistricts', language, { n: districtCount });

  const handleView = () => {
    track('alert_banner_clicked', { severity: 'Critical' });
    if (escalatedOfficial) {
      const linkedEventId = extractEventIdFromAlert(escalatedOfficial.leadAlert);
      if (linkedEventId) {
        enterDevelopingEvent(linkedEventId);
        return;
      }
      if (escalatedOfficial.leadAlert.location_precision !== 'National') {
        setOverlay('alerts', true);
      }
      openAlertDetail(
        escalatedOfficial.leadAlert.id,
        escalatedOfficial.leadAlert.coordinates
      );
      return;
    }
    if (escalatedLegacy) {
      setOverlay('alerts', true);
      selectDistrict(escalatedLegacy.leadAlert.districtCode, 'alert');
    }
  };

  const handleDismiss = () => {
    const next = dismissAlertId(leadId);
    setDismissedIds(next);
  };

  const meta = (
    <span className={cn('flex min-w-0 items-center gap-1.5 leading-4', compact ? 'text-xs' : 'text-[11px]')}>
      <span
        aria-hidden="true"
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold text-white dark:text-slate-950"
        style={{ backgroundColor: 'var(--alert-critical)' }}
      >
        {SEVERITY_GLYPH.Critical}
      </span>
      <span className="shrink-0 font-bold text-[#b91c1c] dark:text-red-300">
        {isBn ? 'সতর্কতা' : 'Alert'}
      </span>
      <span className="min-w-0 truncate font-medium text-[var(--hud-text-muted)] tabular-nums">
        {districtText}
      </span>
    </span>
  );

  return (
    <div
      key={leadId}
      data-hud-zone="alert-banner"
      data-testid="critical-alert-banner"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={cn('pointer-events-auto', compact ? BANNER_CARD_COMPACT : BANNER_CARD_WIDE)}
    >
      <BannerCard
        compact={compact}
        meta={meta}
        title={title}
        viewLabel={`${t('alerts.bannerView', language)}: ${title}`}
        viewTestId="critical-alert-view"
        onView={handleView}
        dismissLabel={t('alerts.dismissBanner', language)}
        dismissTestId="critical-alert-dismiss"
        onDismiss={handleDismiss}
      />
    </div>
  );
}
