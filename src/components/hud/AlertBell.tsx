'use client';

import React, { useMemo } from 'react';
import { Bell, Clock, ExternalLink } from 'lucide-react';
import type { DataSourceStatus } from '@/config/dataStatus';
import {
  ALERT_CATEGORY_STYLE,
  ALERT_SEVERITY_STYLE,
  type AlertDetail,
} from '@/features/news';
import { getNewsService, getPortalAlertsUrl } from '@/services/newsClient';
import {
  OFFICIAL_ALERT_SEVERITY_GLYPH,
  SEVERITY_GLYPH,
  alertSeverityToLevel,
  getHighestAlertSeverity,
  getHighestOfficialAlertSeverity,
  sortAlertsBySeverityAndRecency,
  sortOfficialAlerts,
} from '@/lib/alerts';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { getDistrictName } from '@/lib/geo/districtCodes';
import { formatNumber, formatRelativeTime, severityLabel, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { IconButton, Popover } from '@/components/hud/primitives';
import type { PriorityIssue, SeverityLevel } from '@/types';
import { cn } from '@/lib/utils';

export interface AlertBellProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  issues: readonly PriorityIssue[];
  alertsStatus: DataSourceStatus;
}

function severityChipStyle(severity: SeverityLevel): React.CSSProperties {
  switch (severity) {
    case 'Critical':
      return {
        borderColor: 'var(--alert-critical)',
        color: 'var(--alert-critical)',
      };
    case 'High':
      return {
        borderColor: 'var(--alert-high)',
        color: 'var(--alert-high)',
      };
    case 'Advisory':
      return {
        borderColor: 'var(--alert-advisory)',
        color: 'var(--alert-advisory)',
      };
  }
}

function highestDotColor(severity: SeverityLevel | null): string | null {
  if (severity === 'Critical') return 'var(--alert-critical)';
  if (severity === 'High') return 'var(--alert-high)';
  return null;
}

/**
 * Top-right Alerts bell button + popover (SPEC.md §2.4, §2.6).
 * Static indicator only (no pulsing). Lists active alerts by severity then recency,
 * always pairing glyph + word + colour.
 */
export default function AlertBell({
  open,
  onOpenChange,
  issues,
  alertsStatus,
}: AlertBellProps) {
  const language = useMapStore((s) => s.language);
  const setOverlay = useMapStore((s) => s.setOverlay);
  const selectDistrict = useMapStore((s) => s.selectDistrict);
  const alertsList = useMapStore((s) => s.alertsList);
  const alertsStoreStatus = useMapStore((s) => s.alertsStatus);
  const openAlertDetail = useMapStore((s) => s.openAlertDetail);

  const hasLiveNewsApi = getNewsService() !== null && alertsStatus === 'live';
  const isBn = language === 'bn';

  const sortedAlerts = useMemo(
    () => sortAlertsBySeverityAndRecency(issues),
    [issues]
  );

  const sortedOfficialAlerts = useMemo(
    () => (hasLiveNewsApi && !alertsStoreStatus.unsupported ? sortOfficialAlerts(alertsList) : []),
    [hasLiveNewsApi, alertsStoreStatus.unsupported, alertsList]
  );

  if (alertsStatus === 'hidden') return null;

  const count = hasLiveNewsApi ? sortedOfficialAlerts.length : sortedAlerts.length;
  const highestSeverity: SeverityLevel | null = hasLiveNewsApi
    ? (() => {
        const sev = getHighestOfficialAlertSeverity(sortedOfficialAlerts);
        return sev ? alertSeverityToLevel(sev) : null;
      })()
    : getHighestAlertSeverity(sortedAlerts);
  const dotColor = highestDotColor(highestSeverity);

  const handleSelectAlert = (issue: PriorityIssue) => {
    setOverlay('alerts', true);
    selectDistrict(issue.districtCode, 'alert');
    onOpenChange(false);
  };

  const handleSelectOfficialAlert = (alert: AlertDetail) => {
    if (alert.location_precision !== 'National') {
      setOverlay('alerts', true);
    }
    openAlertDetail(alert.id, alert.coordinates);
    onOpenChange(false);
  };

  const portalAlertsUrl = getPortalAlertsUrl();

  return (
    <Popover
      open={open}
      onOpenChange={onOpenChange}
      side="bottom"
      align="end"
      disableEscapeKey
      aria-label={t('alerts.listHeader', language)}
      className="w-[340px] max-w-[calc(100vw-24px)] p-0 overflow-hidden"
      trigger={(triggerProps) => (
        <IconButton
          {...triggerProps}
          data-testid="alert-bell-toggle"
          aria-label={t('alerts.bellLabel', language, { n: count })}
          tooltipSide="bottom"
          active={open}
          className="relative"
        >
          <Bell size={18} aria-hidden="true" />

          {count > 0 && (
            <span
              data-testid="alert-bell-badge"
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute top-1 right-1 inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5',
                'text-[10px] font-bold leading-none tabular-nums shadow-sm',
                'bg-[var(--hud-text)] text-[var(--bg-primary)]'
              )}
            >
              {dotColor && (
                <span
                  data-testid="alert-bell-dot"
                  className="inline-block h-1.5 w-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: dotColor }}
                />
              )}
              <span>{formatNumber(count, language)}</span>
            </span>
          )}
        </IconButton>
      )}
    >
      <div data-testid="alert-bell-popover" className="flex flex-col">
        {/* Header */}
        <div
          className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b"
          style={{ borderColor: 'var(--hud-border)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-semibold text-[var(--hud-text)] truncate">
              {t('alerts.listHeader', language)}
            </h2>
            {alertsStatus === 'sample' && (
              <span
                data-testid="alerts-sample-tag"
                className="shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium text-[var(--hud-text-muted)]"
                style={{ borderColor: 'var(--hud-border)' }}
              >
                {t('hud.sampleData', language)}
              </span>
            )}
          </div>
          <span className="shrink-0 text-xs font-medium text-[var(--hud-text-muted)] tabular-nums">
            {t('alerts.activeCount', language, { n: count })}
          </span>
        </div>

        {/* Alert Rows */}
        {hasLiveNewsApi ? (
          <>
            {alertsStoreStatus.unsupported ? (
              <div className="px-4 py-5 text-center text-xs text-[var(--hud-text-muted)] space-y-1">
                <p className="font-medium text-[var(--hud-text)]">
                  {isBn
                    ? 'এই সার্ভারে এখনো সরকারি সতর্কতা চালু হয়নি'
                    : 'Official alerts are not enabled on this server yet'}
                </p>
              </div>
            ) : count === 0 ? (
              <div className="px-4 py-6 text-center text-sm text-[var(--hud-text-muted)]">
                {t('alertsTab.emptyTitle', language)}
              </div>
            ) : (
              <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800/70">
                {sortedOfficialAlerts.map((alert) => {
                  const glyph = OFFICIAL_ALERT_SEVERITY_GLYPH[alert.severity];
                  const sevMeta = ALERT_SEVERITY_STYLE[alert.severity];
                  const sevLevel = alertSeverityToLevel(alert.severity);
                  const catMeta = ALERT_CATEGORY_STYLE[alert.alert_category];
                  const primarySlug = districtPcodeToSlug(alert.primary_district_id);
                  const locationLabel =
                    alert.location_precision === 'National'
                      ? isBn
                        ? 'জাতীয় (সারা দেশ)'
                        : 'National (Nationwide)'
                      : (primarySlug ? getDistrictName(primarySlug, language) : null) ??
                        alert.primary_district_id ??
                        (isBn ? 'বাংলাদেশ' : 'Bangladesh');
                  const extraDistricts =
                    alert.affected_district_ids.length > 1
                      ? ` +${formatNumber(alert.affected_district_ids.length - 1, language)}`
                      : '';
                  return (
                    <button
                      key={alert.id}
                      type="button"
                      data-testid={`alert-row-${alert.id}`}
                      data-severity={sevLevel}
                      onClick={() => handleSelectOfficialAlert(alert)}
                      className={cn(
                        'flex w-full min-h-[44px] flex-col gap-1 px-3.5 py-2.5 text-left cursor-pointer',
                        'transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/5 dark:hover:bg-white/8',
                        'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--map-brand)]'
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold leading-none shrink-0"
                            style={severityChipStyle(sevLevel)}
                          >
                            <span aria-hidden="true">{glyph}</span>
                            <span>{isBn ? sevMeta.label_bn : sevMeta.label_en}</span>
                          </span>
                          <span className="truncate text-[10px] font-semibold text-[var(--hud-text-muted)]">
                            {isBn ? catMeta.label_bn : catMeta.label_en}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-xs text-[var(--hud-text-muted)] tabular-nums shrink-0">
                          <Clock size={12} aria-hidden="true" />
                          {formatRelativeTime(alert.issued_at, language)}
                        </span>
                      </div>

                      <p className="text-sm font-semibold leading-snug text-[var(--hud-text)] line-clamp-2">
                        {isBn
                          ? alert.headline_bn || alert.headline_en
                          : alert.headline_en || alert.headline_bn}
                      </p>

                      <span className="text-xs font-medium text-[var(--hud-text-muted)]">
                        {locationLabel}
                        {extraDistricts}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            <div
              className="border-t px-3.5 py-2 flex items-center justify-end"
              style={{ borderColor: 'var(--hud-border)' }}
            >
              <a
                href={portalAlertsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--map-brand)] hover:underline"
              >
                <span>{isBn ? 'সকল সরকারি সতর্কতা পোর্টাল' : 'All Official Alerts'}</span>
                <ExternalLink size={12} aria-hidden="true" />
              </a>
            </div>
          </>
        ) : count === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-[var(--hud-text-muted)]">
            {t('alertsTab.emptyTitle', language)}
          </div>
        ) : (
          <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800/70">
            {sortedAlerts.map((issue) => {
              const glyph = SEVERITY_GLYPH[issue.severity];
              const districtLabel =
                getDistrictName(issue.districtCode, language) ?? issue.districtCode;
              return (
                <button
                  key={issue.id}
                  type="button"
                  data-testid={`alert-row-${issue.id}`}
                  data-severity={issue.severity}
                  onClick={() => handleSelectAlert(issue)}
                  className={cn(
                    'flex w-full min-h-[44px] flex-col gap-1 px-3.5 py-2.5 text-left cursor-pointer',
                    'transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/5 dark:hover:bg-white/8',
                    'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--map-brand)]'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold leading-none"
                      style={severityChipStyle(issue.severity)}
                    >
                      <span aria-hidden="true">{glyph}</span>
                      <span>{severityLabel(issue.severity, language)}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--hud-text-muted)] tabular-nums shrink-0">
                      <Clock size={12} aria-hidden="true" />
                      {formatRelativeTime(issue.timestamp, language)}
                    </span>
                  </div>

                  <p className="text-sm font-semibold leading-snug text-[var(--hud-text)] line-clamp-2">
                    {language === 'bn' ? issue.titleBn : issue.title}
                  </p>

                  <span className="text-xs font-medium text-[var(--hud-text-muted)]">
                    {districtLabel}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Popover>
  );
}
