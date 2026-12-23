'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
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
  sortOfficialAlerts,
} from '@/lib/alerts';
import { getDistrictName } from '@/lib/geo/districtCodes';
import { formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { HudSurface } from '@/components/hud/primitives';
import type { Language, PriorityIssue } from '@/types';
import { cn } from '@/lib/utils';

/** Grade and number of a signal in a headline: "১০ নম্বর মহাবিপদ সংকেত", "Great danger signal 10". */
const SIGNAL_PATTERNS: Record<Language, RegExp> = {
  bn: /([০-৯0-9]+)\s*(?:নম্বর|নং)\s+(\S+(?:\s+\S+)?\s+সংকেত)/u,
  en: /((?:(?:great|local|distant)\s+)?(?:danger|warning|cautionary)\s+signal)\s+(?:no\.?\s*)?(\d+)/i,
};

/**
 * One line for the phone pill: the hazard with its danger grade first, then where. A headline
 * without a recognisable signal is shown as it is.
 */
export function getPhoneAlertLine(title: string, area: string, language: Language): string {
  const match = SIGNAL_PATTERNS[language].exec(title);
  const [grade, number] = language === 'bn' ? [match?.[2], match?.[1]] : [match?.[1], match?.[2]];
  const hazard = grade ? `${grade.charAt(0).toUpperCase()}${grade.slice(1)} ${number}` : title;
  return hazard.includes(area) ? hazard : `${hazard} · ${area}`;
}

/** The alert and national news cards share one width, so the column has a single right edge. */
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
  /** Set when the card's main button opens a list: adds `aria-expanded` and a turning chevron. */
  expanded?: boolean;
  /** Omit for a card that cannot be dismissed. */
  dismiss?: { label: string; testId: string; onDismiss: () => void };
}

/**
 * Card shared by the alert and national news banners. The headline button's `::after` covers the
 * whole card, so a click anywhere opens it; the dismiss button sits above that layer. The headline
 * keeps room for two lines, so every card has the same height.
 */
export function BannerCard({
  touch,
  meta,
  title,
  viewLabel,
  viewTestId,
  onView,
  expanded,
  dismiss,
}: BannerCardProps) {
  const Chevron = expanded === undefined ? ChevronRight : ChevronDown;
  return (
    <HudSurface
      className={cn(
        'relative flex w-full flex-col pl-3',
        touch ? 'pr-1 pb-1' : 'gap-0.5 pt-1 pr-1.5 pb-2'
      )}
      style={{ borderRadius: 'var(--radius-hud-control)' }}
    >
      {/* The 44px buttons reach a little into the headline's empty top edge */}
      <div
        className={cn(
          'flex items-center justify-between gap-1',
          touch ? '-mb-2.5 min-h-11' : 'min-h-7'
        )}
      >
        {meta}
        {dismiss && (
          <button
            type="button"
            data-testid={dismiss.testId}
            onClick={dismiss.onDismiss}
            aria-label={dismiss.label}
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
        )}
      </div>
      <button
        type="button"
        data-testid={viewTestId}
        aria-label={viewLabel}
        aria-expanded={expanded}
        onClick={onView}
        className={cn(
          'group/view flex w-full min-w-0 cursor-pointer items-end gap-1 text-left focus-visible:outline-none',
          'after:absolute after:inset-0 after:rounded-[inherit] after:content-[""]',
          'after:transition-colors after:duration-[var(--motion-fast)]',
          'hover:after:bg-slate-900/4 dark:hover:after:bg-white/6',
          'focus-visible:after:outline-2 focus-visible:after:outline-[var(--map-brand)]',
          touch ? 'min-h-11 pr-1' : 'min-h-[38px]'
        )}
      >
        <span
          data-banner-headline=""
          className="line-clamp-2 min-w-0 flex-1 self-start text-[13px] leading-[1.45] font-semibold text-[var(--hud-text)]"
        >
          {title}
        </span>
        <Chevron
          size={14}
          aria-hidden="true"
          className={cn(
            'mb-0.5 shrink-0 text-[var(--hud-text-muted)] transition-transform duration-[var(--motion-fast)] group-hover/view:text-[var(--hud-text)]',
            expanded === undefined && 'group-hover/view:translate-x-0.5',
            expanded && 'rotate-180'
          )}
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
  /** What the banner is, such as Alert or National. */
  label: string;
  /** Shown in place of `label`, which is then read out before it. Cut with an ellipsis if too long. */
  headline?: string;
  /** Localized count in the badge, or `null` for none. */
  count: string | null;
  /** Read after the label: the headline that the pill has no room to show. */
  description: string;
  viewTestId: string;
  onView: () => void;
  /** Set when the pill opens a list: adds `aria-expanded` and a turning chevron. */
  expanded?: boolean;
  /** Trailing 44px control, such as dismiss. */
  action?: React.ReactNode;
}

/** Phone form of a banner: a 36px pill whose controls respond over 44px. */
export function BannerPill({
  icon,
  label,
  headline,
  count,
  description,
  viewTestId,
  onView,
  expanded,
  action,
}: BannerPillProps) {
  return (
    // The surface and the controls share one grid cell
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
      <HudSurface
        aria-hidden="true"
        className="[grid-area:1/1] my-1"
        style={{ borderRadius: 'var(--radius-hud-chip)' }}
      />
      <div className="z-[1] flex min-w-0 items-center [grid-area:1/1]">
        <button
          type="button"
          data-testid={viewTestId}
          onClick={onView}
          aria-expanded={expanded}
          className={cn(
            BANNER_PILL_BUTTON_CLASS,
            'relative gap-1.5 pl-3 text-[var(--hud-text)]',
            !action && 'pr-3',
            headline && 'min-w-0 shrink'
          )}
        >
          {icon}
          {headline ? (
            <span className="min-w-0 truncate text-[13px] leading-5 font-semibold">
              <span className="sr-only">{label}: </span>
              {headline}
            </span>
          ) : (
            <span className="text-[13px] leading-5 font-semibold whitespace-nowrap">{label}</span>
          )}
          {count !== null && (
            <span
              aria-hidden="true"
              data-testid={`${viewTestId}-count`}
              className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-slate-200 px-1 text-[11px] leading-none font-bold text-slate-800 tabular-nums dark:bg-slate-700 dark:text-slate-100"
            >
              {count}
            </span>
          )}
          {expanded !== undefined && (
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={cn(
                'shrink-0 text-[var(--hud-text-muted)] transition-transform duration-[var(--motion-fast)]',
                expanded && 'rotate-180'
              )}
            />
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
 * Dismissible per alert id and severity for the tab session (`sessionStorage`) and announced once via `aria-live="polite"`.
 */
export default function CriticalAlertBanner({
  issues,
  alertsStatus,
  layout = 'card',
  touch = false,
}: CriticalAlertBannerProps) {
  const language = useMapStore((s) => s.language);
  const alertsOverlayOn = useMapStore((s) => s.overlays.alerts);
  const setOverlay = useMapStore((s) => s.setOverlay);
  const selectDistrict = useMapStore((s) => s.selectDistrict);
  const alertsList = useMapStore((s) => s.alertsList);
  const alertsStoreStatus = useMapStore((s) => s.alertsStatus);
  const openAlertDetail = useMapStore((s) => s.openAlertDetail);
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
  const lead = hasLiveNewsApi ? escalatedOfficial?.leadAlert : escalatedLegacy?.leadAlert;
  const leadId = lead?.id ?? null;
  // A dismissed alert comes back when its severity changes
  const dismissKey = lead ? `${lead.id}:${lead.severity}` : null;
  // The Alerts lens already lists every alert in its filter bar and pins. An alert that repeats the
  // developing spotlight still shows: that event lives in the Layers menu, not on the canvas.
  const isVisible = Boolean(dismissKey && !dismissedIds.has(dismissKey) && !alertsOverlayOn);

  useEffect(() => {
    if (!isVisible || !leadId) return;
    if (lastShownAlertIdRef.current === leadId) return;
    lastShownAlertIdRef.current = leadId;
    track('alert_banner_shown', { severity: 'Critical' });
  }, [isVisible, leadId]);

  if (!leadId || !dismissKey || !isVisible) return null;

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

  // The pill names the lead alert's own district; the count beside it stands for the others
  const leadDistrict = escalatedOfficial
    ? escalatedOfficial.leadAlert.primary_district_id &&
      getDistrictName(escalatedOfficial.leadAlert.primary_district_id, language)
    : escalatedLegacy && getDistrictName(escalatedLegacy.leadAlert.districtCode, language);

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
    const next = dismissAlertId(dismissKey);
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
      className={cn('pointer-events-auto', layout === 'card' ? BANNER_CARD_WIDTH : 'min-w-0 max-w-[280px]')}
    >
      {layout === 'pill' ? (
        <BannerPill
          icon={severityIcon}
          label={label}
          headline={getPhoneAlertLine(title, leadDistrict || districtText, language)}
          count={alertCount > 1 ? formatNumber(alertCount, language) : null}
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
          dismiss={{
            label: t('alerts.dismissBanner', language),
            testId: 'critical-alert-dismiss',
            onDismiss: handleDismiss,
          }}
        />
      )}
    </div>
  );
}
