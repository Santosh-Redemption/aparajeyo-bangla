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
  sortOfficialAlerts,
} from '@/lib/alerts';
import { formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { HudSurface } from '@/components/hud/primitives';
import type { PriorityIssue } from '@/types';
import { cn } from '@/lib/utils';

/** Both cards share one width, so the stacked column has a single right edge. */
export const BANNER_CARD_WIDTH = 'w-[280px] max-w-full';

/** `card`: headline card for 768px and up. `pill`: icon and short label for phones. */
export type BannerLayout = 'card' | 'pill';

export interface BannerCardProps {
  /** 44px buttons in the tag row, for tablets. Otherwise they are 28px. */
  touch: boolean;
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
  touch,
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
  return (
    <HudSurface
      className={cn(
        'relative flex w-full flex-col pl-3',
        touch ? 'pr-1 pb-1' : 'gap-0.5 pt-1 pr-1.5 pb-2'
      )}
      style={{ borderRadius: 'var(--radius-hud-control)' }}
    >
      {/* The 44px buttons reach a little into the headline's empty top edge */}
      <div className={cn('flex items-center justify-between gap-1', touch && '-mb-2.5')}>
        {meta}
        {/* Not positioned, so a popover in `action` hangs from the card and not from its button */}
        <div className="flex shrink-0 items-center gap-0.5 [&>div]:static">
          {action}
          <button
            type="button"
            data-testid={dismissTestId}
            onClick={onDismiss}
            aria-label={dismissLabel}
            className={cn(
              'relative z-10 inline-flex shrink-0 items-center justify-center rounded-[8px]',
              touch ? 'h-11 w-11' : 'h-7 w-7',
              'text-[var(--hud-text-muted)] hover:text-[var(--hud-text)] hover:bg-slate-900/6 dark:hover:bg-white/10',
              'transition-colors duration-[var(--motion-fast)] cursor-pointer',
              'focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]'
            )}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
      <button
        type="button"
        data-testid={viewTestId}
        aria-label={viewLabel}
        onClick={onView}
        className={cn(
          'group/view flex w-full min-w-0 cursor-pointer items-end gap-1 text-left focus-visible:outline-none',
          'after:absolute after:inset-0 after:rounded-[inherit] after:content-[""]',
          'after:transition-colors after:duration-[var(--motion-fast)]',
          'hover:after:bg-slate-900/4 dark:hover:after:bg-white/6',
          'focus-visible:after:outline-2 focus-visible:after:outline-[var(--map-brand)]',
          touch && 'min-h-11 pr-1'
        )}
      >
        <span
          data-banner-headline=""
          className="line-clamp-2 min-w-0 flex-1 self-start text-[13px] leading-[1.45] font-semibold text-[var(--hud-text)]"
        >
          {title}
        </span>
        <ChevronRight
          size={14}
          aria-hidden="true"
          className="mb-0.5 shrink-0 text-[var(--hud-text-muted)] transition-transform duration-[var(--motion-fast)] group-hover/view:translate-x-0.5 group-hover/view:text-[var(--hud-text)]"
        />
      </button>
    </HudSurface>
  );
}

/** Classes for a 44px control inside a `BannerPill`. */
export const BANNER_PILL_BUTTON_CLASS =
  'inline-flex h-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--hud-text-muted)] hover:text-[var(--hud-text)] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[var(--map-brand)]';

export interface BannerPillProps {
  icon: React.ReactNode;
  label: string;
  /** Localized count in the badge, or `null` for none. */
  count: string | null;
  /** Read after the label: the headline that the pill has no room to show. */
  description: string;
  viewTestId: string;
  onView: () => void;
  /** Trailing 44px control: dismiss, or the list of other events. */
  action: React.ReactNode;
}

/** Phone form of a banner: a 36px pill whose controls respond over 44px. */
export function BannerPill({
  icon,
  label,
  count,
  description,
  viewTestId,
  onView,
  action,
}: BannerPillProps) {
  return (
    // The surface and the controls share one grid cell. Neither is positioned, so a popover in
    // `action` hangs from the row of pills, which has room for it on a 360px screen.
    <div className="grid">
      <HudSurface
        aria-hidden="true"
        className="[grid-area:1/1] my-1"
        style={{ borderRadius: 'var(--radius-hud-chip)' }}
      />
      <div className="z-[1] flex items-center [grid-area:1/1] [&>div]:static">
        <button
          type="button"
          data-testid={viewTestId}
          onClick={onView}
          className={cn(BANNER_PILL_BUTTON_CLASS, 'relative gap-1.5 pl-3 text-[var(--hud-text)]')}
        >
          {icon}
          <span className="text-[13px] leading-5 font-semibold whitespace-nowrap">{label}</span>
          {count !== null && (
            <span
              aria-hidden="true"
              data-testid={`${viewTestId}-count`}
              className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-slate-200 px-1 text-[11px] leading-none font-bold text-slate-800 tabular-nums dark:bg-slate-700 dark:text-slate-100"
            >
              {count}
            </span>
          )}
          <span className="sr-only">: {description}</span>
        </button>
        {action}
      </div>
    </div>
  );
}

export interface CriticalAlertBannerProps {
  issues: readonly PriorityIssue[];
  alertsStatus: DataSourceStatus;
  layout?: BannerLayout;
  /** Below 1024px: 44px buttons in the card. */
  touch?: boolean;
}

/**
 * Static critical escalation card (a pill on phones) placed under search (SPEC.md §2.4, §2.6).
 * Only renders when `alertsStatus === 'live'` and an active Critical alert exists.
 * Dismissible per alert id for the tab session (`sessionStorage`) and announced once via `aria-live="polite"`.
 */
export default function CriticalAlertBanner({
  issues,
  alertsStatus,
  layout = 'card',
  touch = false,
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

  // Every alert that qualifies for this banner, not only the one it names
  const alertCount = escalatedOfficial
    ? sortOfficialAlerts(alertsList).filter(
        (a) => a.is_high_priority && (a.severity === 'extreme' || a.severity === 'severe')
      ).length
    : issues.filter((issue) => issue.severity === 'Critical').length;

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

  const label = isBn ? 'সতর্কতা' : 'Alert';
  const severityIcon = (
    <span
      aria-hidden="true"
      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold text-white dark:text-slate-950"
      style={{ backgroundColor: 'var(--alert-critical)' }}
    >
      {SEVERITY_GLYPH.Critical}
    </span>
  );
  const meta = (
    <span className="flex min-w-0 items-center gap-1.5 text-[11px] leading-4">
      {severityIcon}
      <span className="shrink-0 font-bold text-[#b91c1c] dark:text-red-300">{label}</span>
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
      className={cn('pointer-events-auto', layout === 'card' && BANNER_CARD_WIDTH)}
    >
      {layout === 'pill' ? (
        <BannerPill
          icon={severityIcon}
          label={label}
          count={formatNumber(alertCount, language)}
          description={`${title} (${districtText})`}
          viewTestId="critical-alert-view"
          onView={handleView}
          action={
            <button
              type="button"
              data-testid="critical-alert-dismiss"
              onClick={handleDismiss}
              aria-label={t('alerts.dismissBanner', language)}
              className={cn(BANNER_PILL_BUTTON_CLASS, 'w-11')}
            >
              <X size={14} aria-hidden="true" />
            </button>
          }
        />
      ) : (
        <BannerCard
          touch={touch}
          meta={meta}
          title={title}
          viewLabel={`${t('alerts.bannerView', language)}: ${title}`}
          viewTestId="critical-alert-view"
          onView={handleView}
          dismissLabel={t('alerts.dismissBanner', language)}
          dismissTestId="critical-alert-dismiss"
          onDismiss={handleDismiss}
        />
      )}
    </div>
  );
}
