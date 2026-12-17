'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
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

export interface CriticalAlertBannerProps {
  issues: readonly PriorityIssue[];
  alertsStatus: DataSourceStatus;
  /** Below 768px: the two-line headline is the view control and dismiss is 44px. */
  compact?: boolean;
}

/**
 * Static critical escalation banner placed under search (SPEC.md §2.4, §2.6).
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

  return (
    <div
      key={leadId}
      data-hud-zone="alert-banner"
      data-testid="critical-alert-banner"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-auto w-full sm:max-w-[580px]"
    >
      <HudSurface
        className={cn(
          'flex min-h-[42px] items-center',
          compact ? 'gap-2 py-1 pr-1 pl-3' : 'gap-2.5 px-3 py-1.5'
        )}
        style={{ borderRadius: 'var(--radius-hud-control)' }}
      >
        <span
          aria-hidden="true"
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold text-white dark:text-slate-950"
          style={{ backgroundColor: 'var(--alert-critical)' }}
        >
          {SEVERITY_GLYPH.Critical}
        </span>

        {compact ? (
          <button
            type="button"
            data-testid="critical-alert-view"
            onClick={handleView}
            className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center rounded-[8px] text-left focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
          >
            <span className="line-clamp-2 text-sm leading-[1.45] font-semibold text-[var(--hud-text)]">
              {title}
              <span className="text-xs font-medium text-[var(--hud-text-muted)] tabular-nums">
                {' · '}
                {districtText}
              </span>
            </span>
          </button>
        ) : (
          <>
            <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--hud-text)]">
              <span className="font-semibold">{title}</span>
              <span className="mx-1.5 text-[var(--hud-text-muted)]" aria-hidden="true">
                ·
              </span>
              <span className="text-xs text-[var(--hud-text-muted)] tabular-nums">
                {districtText}
              </span>
            </p>

            <button
              type="button"
              data-testid="critical-alert-view"
              onClick={handleView}
              className={cn(
                'inline-flex h-7 shrink-0 items-center justify-center rounded-[8px] border px-2.5',
                'border-[var(--hud-border)] text-xs font-semibold text-[var(--map-brand)]',
                'transition-colors duration-[var(--motion-fast)] cursor-pointer',
                'hover:bg-slate-900/6 dark:hover:bg-white/10',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]'
              )}
            >
              {t('alerts.bannerView', language)}
            </button>
          </>
        )}

        <button
          type="button"
          data-testid="critical-alert-dismiss"
          onClick={handleDismiss}
          aria-label={t('alerts.dismissBanner', language)}
          className={cn(
            'inline-flex shrink-0 items-center justify-center rounded-[8px]',
            compact ? 'h-11 w-11' : 'h-7 w-7',
            'text-[var(--hud-text-muted)] hover:text-[var(--hud-text)] hover:bg-slate-900/6 dark:hover:bg-white/10',
            'transition-colors duration-[var(--motion-fast)] cursor-pointer',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]'
          )}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </HudSurface>
    </div>
  );
}
