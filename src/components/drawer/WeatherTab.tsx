'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronRight,
  CloudRain,
  Droplets,
  RefreshCw,
  Sun,
  Thermometer,
} from 'lucide-react';
import {
  ALERT_CATEGORY_STYLE,
  ALERT_SEVERITY_STYLE,
} from '@/features/news';
import {
  formatComfortTier,
  formatRainLevel,
  formatWeatherNumber,
  toBanglaDigits,
  type ComfortTier,
  type RainLevel,
  type WeatherDistrictDetailResponse,
} from '@/features/weather';
import {
  OFFICIAL_ALERT_SEVERITY_GLYPH,
  alertSeverityToLevel,
  sortOfficialAlerts,
} from '@/lib/alerts';
import {
  formatBstHourLabel,
  formatShortBstHour,
  getBstHourFromIso,
  getWmoLucideIcon,
  resolveWeatherSlotIndex,
  slotIndexToBstHour,
} from '@/lib/weatherUi';
import { t } from '@/i18n/map';
import { getWeatherService } from '@/services/weatherClient';
import { useMapStore } from '@/store/useMapStore';
import type { Language, SeverityLevel } from '@/types';
import { cn } from '@/lib/utils';

export interface WeatherTabProps {
  districtPcode: string | null;
}

function formatIssuedTime(bstIso: string, lang: Language): string {
  const match = /T(\d{2}:\d{2})/.exec(bstIso);
  if (!match) return '';
  return lang === 'bn' ? toBanglaDigits(match[1]) : match[1];
}

function rainBadgeTone(level: RainLevel, isDark: boolean): string {
  switch (level) {
    case 'very_heavy':
    case 'heavy':
      return isDark
        ? 'border-blue-500/60 bg-blue-950 text-blue-200'
        : 'border-blue-700/35 bg-blue-50 text-blue-900';
    case 'moderately_heavy':
    case 'moderate':
      return isDark
        ? 'border-sky-500/50 bg-sky-950 text-sky-200'
        : 'border-sky-600/35 bg-sky-50 text-sky-900';
    case 'light':
      return isDark
        ? 'border-slate-700 bg-slate-800 text-sky-300'
        : 'border-sky-300 bg-sky-50/70 text-sky-800';
    case 'none':
    default:
      return isDark
        ? 'border-slate-700 bg-slate-800 text-slate-300'
        : 'border-slate-300 bg-slate-100 text-slate-700';
  }
}

function comfortBadgeTone(tier: ComfortTier, isDark: boolean): string {
  switch (tier) {
    case 'extreme_heat':
      return isDark
        ? 'border-red-500/60 bg-red-950 text-red-200'
        : 'border-red-700/35 bg-red-50 text-red-900';
    case 'heat_caution':
      return isDark
        ? 'border-amber-500/60 bg-amber-950 text-amber-200'
        : 'border-amber-700/35 bg-amber-50 text-amber-900';
    case 'muggy':
      return isDark
        ? 'border-amber-600/45 bg-slate-800 text-amber-300'
        : 'border-amber-400 bg-amber-50/70 text-amber-900';
    case 'cold_wave':
    case 'cool':
      return isDark
        ? 'border-teal-500/50 bg-teal-950 text-teal-200'
        : 'border-teal-600/35 bg-teal-50 text-teal-900';
    case 'comfortable':
    default:
      return isDark
        ? 'border-emerald-600/45 bg-slate-800 text-emerald-300'
        : 'border-emerald-600/30 bg-emerald-50 text-emerald-900';
  }
}

function alertSeverityStyle(sev: SeverityLevel): React.CSSProperties {
  if (sev === 'Critical') {
    return { borderColor: 'var(--alert-critical)', color: 'var(--alert-critical)' };
  }
  if (sev === 'High') {
    return { borderColor: 'var(--alert-high)', color: 'var(--alert-high)' };
  }
  return { borderColor: 'var(--alert-advisory)', color: 'var(--alert-advisory)' };
}

function WmoWeatherGlyph({ code, isDay }: { code: number; isDay: boolean }) {
  return React.createElement(getWmoLucideIcon(code, isDay), {
    size: 20,
    'aria-hidden': true,
  });
}

/** Shown instead of a forecast when there is no live or cached one. Never shows numbers. */
export function WeatherUnavailable({
  language,
  onRetry,
  className,
}: {
  language: Language;
  onRetry: () => void;
  className?: string;
}) {
  return (
    <div data-testid="district-weather-error" className={cn(className, 'space-y-3 p-5 text-center')}>
      <p className="text-sm font-medium text-[var(--hud-text)]">
        {t('weather.unavailable', language)}
      </p>
      <p
        className={cn(
          'text-xs text-[var(--hud-text-muted)]',
          language === 'bn' ? 'leading-[1.65]' : 'leading-relaxed'
        )}
      >
        {t('weather.bmdReference', language)}
      </p>
      <button
        type="button"
        data-testid="district-weather-retry"
        onClick={onRetry}
        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 cursor-pointer"
      >
        <RefreshCw size={13} aria-hidden="true" />
        <span>{t('weather.retry', language)}</span>
      </button>
    </div>
  );
}

/**
 * District Weather Panel (`WeatherTab` inside `DistrictPanelV2`).
 * Fetches full 48h district forecast via `weatherClient.getDistrictWeather(pcode)`,
 * renders WMO icon + 2 Bengal Editorial summary cards (Rain Outlook & Feels-Like Comfort),
 * a compact 24h hourly rain/temperature SVG chart, and non-blocking `ADM2_PCODE` alert cross-links.
 */
export function WeatherTab({ districtPcode }: WeatherTabProps) {
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const weatherHour = useMapStore((s) => s.weatherHour);
  const weatherStatus = useMapStore((s) => s.weatherStatus);
  const setWeatherHour = useMapStore((s) => s.setWeatherHour);
  const setWeatherStatus = useMapStore((s) => s.setWeatherStatus);
  const alertsList = useMapStore((s) => s.alertsList);
  const alertsStatus = useMapStore((s) => s.alertsStatus);
  const openAlertDetail = useMapStore((s) => s.openAlertDetail);

  const isDark = theme === 'dark';
  const isBn = language === 'bn';
  const tempUnit = isBn ? '°সে' : '°C';
  const mmUnit = isBn ? 'মিমি' : 'mm';

  const [fetchState, setFetchState] = useState<{
    pcode: string;
    retrySeq: number;
    data: WeatherDistrictDetailResponse | null;
    failed: boolean;
  } | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);

  useEffect(() => {
    if (!districtPcode) return;
    let cancelled = false;
    const pcode = districtPcode.toUpperCase();
    const seq = retrySeq;

    const service = getWeatherService();
    service
      .getDistrictWeather(pcode)
      .then((res) => {
        if (!cancelled) {
          setFetchState({ pcode, retrySeq: seq, data: res, failed: false });
          const actualSource = service.getSource();
          if (actualSource === 'live') {
            setWeatherStatus({ source: 'live', error: null });
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFetchState({ pcode, retrySeq: seq, data: null, failed: true });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [districtPcode, retrySeq, setWeatherStatus]);

  const normalizedPcode = districtPcode?.toUpperCase() ?? null;
  const isCurrent =
    normalizedPcode !== null &&
    fetchState !== null &&
    fetchState.pcode === normalizedPcode &&
    fetchState.retrySeq === retrySeq;

  const detail = isCurrent ? fetchState.data : null;
  const loading = Boolean(normalizedPcode && !isCurrent);
  const failed = Boolean(isCurrent && fetchState.failed);

  // Cross-link active client-side alerts matching the district's ADM2_PCODE without blocking
  const matchingAlerts = useMemo(() => {
    if (!normalizedPcode || alertsStatus.unsupported || alertsList.length === 0) {
      return [];
    }
    return sortOfficialAlerts(
      alertsList.filter(
        (a) =>
          a.is_active &&
          (a.primary_district_id?.toUpperCase() === normalizedPcode ||
            a.affected_district_ids.some((id) => id.toUpperCase() === normalizedPcode))
      )
    );
  }, [normalizedPcode, alertsStatus.unsupported, alertsList]);

  const cardClass = cn(
    'rounded-xl border p-4',
    isDark
      ? 'border-slate-800 bg-slate-900 text-slate-100'
      : 'border-slate-200 bg-[var(--surface-paper)] text-slate-900'
  );

  if (loading) {
    return (
      <div
        role="status"
        data-testid="district-weather-skeleton"
        className="space-y-3 pb-4"
      >
        <span className="sr-only">{t('panel.loading', language)}</span>
        <div className="h-16 rounded-xl border border-slate-200/70 bg-slate-100 dark:border-slate-800 dark:bg-slate-900 animate-pulse motion-reduce:animate-none" />
        <div className="h-32 rounded-xl border border-slate-200/70 bg-slate-100 dark:border-slate-800 dark:bg-slate-900 animate-pulse motion-reduce:animate-none" />
        <div className="h-32 rounded-xl border border-slate-200/70 bg-slate-100 dark:border-slate-800 dark:bg-slate-900 animate-pulse motion-reduce:animate-none" />
        <div className="h-40 rounded-xl border border-slate-200/70 bg-slate-100 dark:border-slate-800 dark:bg-slate-900 animate-pulse motion-reduce:animate-none" />
      </div>
    );
  }

  if (failed || !detail) {
    return (
      <WeatherUnavailable
        language={language}
        onRetry={() => setRetrySeq((n) => n + 1)}
        className={cardClass}
      />
    );
  }

  const { verdict } = detail;
  const issuedTime = formatIssuedTime(detail.issued_at, language);

  const nextRainDisplay =
    verdict.next_rain_in_hours === null
      ? t('weather.nextRainNone', language)
      : verdict.next_rain_in_hours === 0
        ? t('weather.nextRainNow', language)
        : t('weather.nextRainHours', language, {
            h: formatWeatherNumber(verdict.next_rain_in_hours, language, 0),
          });

  // 24h chart geometry over the first 24 hours of `hourly_48h`
  const points24 = detail.hourly_48h.slice(0, 24);
  const activeSlot = resolveWeatherSlotIndex(detail.hourly_start, weatherHour);
  const activePoint = points24[activeSlot] ?? points24[0];
  const activePointHour = activePoint
    ? getBstHourFromIso(activePoint.valid_at)
    : slotIndexToBstHour(detail.hourly_start, activeSlot);

  const maxPrecip = Math.max(5, ...points24.map((p) => p.precipitation));
  const temps = points24.map((p) => p.apparent_temperature);
  const minTemp = Math.min(...temps);
  const maxTemp = Math.max(...temps);
  const tempSpan = Math.max(2, maxTemp - minTemp);

  const svgWidth = 312;
  const svgHeight = 112;
  const padX = 10;
  const plotTop = 16;
  const plotBottom = 90;
  const plotHeight = plotBottom - plotTop;
  const stepX = points24.length > 1 ? (svgWidth - padX * 2) / (points24.length - 1) : 12;
  const barWidth = Math.max(5, Math.floor(stepX * 0.62));

  const tempPolyline = points24
    .map((pt, idx) => {
      const x = padX + idx * stepX;
      const norm = (pt.apparent_temperature - minTemp) / tempSpan;
      const y = plotBottom - 10 - norm * (plotHeight - 20);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const tickIndices = [0, 6, 12, 18, 23].filter((i) => i < points24.length);

  return (
    <div data-testid="district-section-weather" className="space-y-3 pb-4">
      {/* Top WMO Current Condition Header */}
      <section
        data-testid="weather-current-header"
        className={cn(cardClass, 'flex items-center justify-between gap-3 py-3.5')}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={cn(
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border',
              isDark
                ? 'border-slate-700 bg-slate-950 text-emerald-400'
                : 'border-slate-300 bg-white text-[var(--map-brand)]'
            )}
          >
            <WmoWeatherGlyph code={verdict.weather_code} isDay={verdict.is_day} />
          </div>
          <div className="min-w-0">
            <p
              data-testid="weather-wmo-label"
              className="truncate text-sm font-bold text-[var(--hud-text)]"
            >
              {verdict.weather_label[language]}
            </p>
            {issuedTime && (
              <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--hud-text-muted)]">
                {t('weather.issuedAt', language, { time: issuedTime })}
              </p>
            )}
            {weatherStatus.source === 'mock' && (
              <span
                data-testid="weather-tab-offline-badge"
                className={cn(
                  'mt-1 inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                  isDark
                    ? 'border-amber-500/40 bg-amber-950/70 text-amber-300'
                    : 'border-amber-500/50 bg-amber-50 text-amber-800'
                )}
              >
                {t('weather.offlineDemo', language)}
              </span>
            )}
          </div>
        </div>

        <div className="shrink-0 text-right font-mono tabular-nums">
          <span className="text-lg font-bold text-[var(--hud-text)]">
            {formatWeatherNumber(verdict.temperature_c, language, 1)}
            {tempUnit}
          </span>
          <span className="block text-[11px] text-[var(--hud-text-muted)]">
            {t('weather.feelsLike', language)}{' '}
            {formatWeatherNumber(verdict.apparent_temperature_c, language, 1)}
            {tempUnit}
          </span>
        </div>
      </section>

      {/* Card 1: Rain Outlook (BMD rain_level_24h & next_rain_in_hours) */}
      <section data-testid="weather-card-rain" className={cn(cardClass, 'space-y-3')}>
        <div className="flex items-center justify-between gap-2 border-b border-[var(--hud-border)] pb-2.5">
          <h3 className="flex items-center gap-2 text-xs font-semibold text-[var(--hud-text-muted)]">
            <CloudRain size={14} className="shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>{t('weather.rainOutlook', language)}</span>
          </h3>
          <span
            data-testid="weather-rain-level-badge"
            className={cn(
              'inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold',
              rainBadgeTone(verdict.rain_level_24h, isDark)
            )}
          >
            {formatRainLevel(verdict.rain_level_24h, language)}
          </span>
        </div>

        <dl className="grid grid-cols-3 gap-2 text-xs">
          <div
            className={cn(
              'rounded-lg border px-2.5 py-2',
              isDark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-white'
            )}
          >
            <dt className="text-[11px] text-[var(--hud-text-muted)]">
              {t('weather.rain24hTotal', language)}
            </dt>
            <dd className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[var(--hud-text)]">
              {formatWeatherNumber(verdict.rain_24h_total_mm, language, 1)} {mmUnit}
            </dd>
          </div>

          <div
            className={cn(
              'rounded-lg border px-2.5 py-2',
              isDark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-white'
            )}
          >
            <dt className="text-[11px] text-[var(--hud-text-muted)]">
              {t('weather.nextRain', language)}
            </dt>
            <dd
              data-testid="weather-next-rain"
              className="mt-0.5 text-xs font-bold tabular-nums text-[var(--hud-text)]"
            >
              {nextRainDisplay}
            </dd>
          </div>

          <div
            className={cn(
              'rounded-lg border px-2.5 py-2',
              isDark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-white'
            )}
          >
            <dt className="text-[11px] text-[var(--hud-text-muted)]">
              {t('weather.maxChance', language)}
            </dt>
            <dd className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[var(--hud-text)]">
              {formatWeatherNumber(verdict.max_rain_prob_24h, language, 0)}%
            </dd>
          </div>
        </dl>

        <p
          className={cn(
            'text-xs leading-relaxed text-[var(--hud-text)]',
            isBn && 'leading-[1.65]'
          )}
        >
          {verdict.rain_summary[language]}
        </p>
      </section>

      {/* Card 2: Feels-Like Comfort (comfort_tier, actual vs apparent °C, humidity, UV) */}
      <section data-testid="weather-card-comfort" className={cn(cardClass, 'space-y-3')}>
        <div className="flex items-center justify-between gap-2 border-b border-[var(--hud-border)] pb-2.5">
          <h3 className="flex items-center gap-2 text-xs font-semibold text-[var(--hud-text-muted)]">
            <Thermometer size={14} className="shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>{t('weather.feelsLikeComfort', language)}</span>
          </h3>
          <span
            data-testid="weather-comfort-tier-badge"
            className={cn(
              'inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold',
              comfortBadgeTone(verdict.comfort_tier, isDark)
            )}
          >
            {formatComfortTier(verdict.comfort_tier, language)}
          </span>
        </div>

        <dl className="grid grid-cols-2 gap-2 text-xs">
          <div
            className={cn(
              'rounded-lg border px-2.5 py-2',
              isDark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-white'
            )}
          >
            <dt className="text-[11px] text-[var(--hud-text-muted)]">
              {t('weather.feelsLike', language)} / {t('weather.actualTemp', language)}
            </dt>
            <dd className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[var(--hud-text)]">
              {formatWeatherNumber(verdict.apparent_temperature_c, language, 1)}
              {tempUnit}{' '}
              <span className="text-xs font-medium text-[var(--hud-text-muted)]">
                ({formatWeatherNumber(verdict.temperature_c, language, 1)}
                {tempUnit})
              </span>
            </dd>
          </div>

          <div
            className={cn(
              'rounded-lg border px-2.5 py-2 flex flex-col justify-between',
              isDark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-white'
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <dt className="inline-flex items-center gap-1 text-[11px] text-[var(--hud-text-muted)]">
                <Droplets size={11} aria-hidden="true" />
                <span>{t('weather.humidity', language)}</span>
              </dt>
              <dd className="font-mono text-xs font-bold tabular-nums text-[var(--hud-text)]">
                {formatWeatherNumber(verdict.relative_humidity_pct, language, 0)}%
              </dd>
            </div>
            <div className="mt-1 flex items-center justify-between gap-2">
              <dt className="inline-flex items-center gap-1 text-[11px] text-[var(--hud-text-muted)]">
                <Sun size={11} aria-hidden="true" />
                <span>{t('weather.uvIndex', language)}</span>
              </dt>
              <dd className="font-mono text-xs font-bold tabular-nums text-[var(--hud-text)]">
                {formatWeatherNumber(verdict.uv_index, language, 1)}
              </dd>
            </div>
          </div>
        </dl>

        <p
          className={cn(
            'text-xs leading-relaxed text-[var(--hud-text)]',
            isBn && 'leading-[1.65]'
          )}
        >
          {verdict.comfort_summary[language]}
        </p>
      </section>

      {/* Compact 24h Hourly Rain & Apparent Temperature SVG Chart */}
      <section data-testid="weather-hourly-chart" className={cn(cardClass, 'space-y-2.5')}>
        <div className="flex items-center justify-between gap-2 border-b border-[var(--hud-border)] pb-2">
          <h3 className="text-xs font-semibold text-[var(--hud-text-muted)]">
            {t('weather.hourly24h', language)}
          </h3>
          {activePoint && (
            <span
              data-testid="weather-chart-active-readout"
              className="font-mono text-[11px] font-semibold tabular-nums text-[var(--hud-text)]"
            >
              {formatBstHourLabel(activePointHour, language)} ·{' '}
              {formatWeatherNumber(activePoint.apparent_temperature, language, 1)}
              {tempUnit} · {formatWeatherNumber(activePoint.precipitation, language, 1)} {mmUnit}
            </span>
          )}
        </div>

        <div
          className={cn(
            'rounded-lg border p-2',
            isDark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-white'
          )}
        >
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="h-[112px] w-full select-none"
            role="img"
            aria-label={t('weather.hourly24h', language)}
          >
            {/* Reference baseline & mid gridline */}
            <line
              x1={padX}
              y1={plotTop}
              x2={svgWidth - padX}
              y2={plotTop}
              stroke={isDark ? '#1e293b' : '#e2e8f0'}
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <line
              x1={padX}
              y1={plotBottom}
              x2={svgWidth - padX}
              y2={plotBottom}
              stroke={isDark ? '#334155' : '#cbd5e1'}
              strokeWidth="1"
            />

            {/* Active scrubbed hour highlight line */}
            {points24[activeSlot] && (
              <line
                x1={padX + activeSlot * stepX}
                y1={plotTop - 4}
                x2={padX + activeSlot * stepX}
                y2={plotBottom}
                stroke={isDark ? '#10b981' : '#005a43'}
                strokeWidth="1.25"
              />
            )}

            {/* Hourly precipitation bars */}
            {points24.map((pt, idx) => {
              const cx = padX + idx * stepX;
              const barH =
                pt.precipitation > 0
                  ? Math.max(3, (pt.precipitation / maxPrecip) * (plotHeight * 0.65))
                  : 0;
              const isSelected = idx === activeSlot;
              return (
                <g key={pt.valid_at}>
                  {barH > 0 && (
                    <rect
                      x={cx - barWidth / 2}
                      y={plotBottom - barH}
                      width={barWidth}
                      height={barH}
                      rx={1.5}
                      fill={
                        isSelected
                          ? isDark
                            ? '#38bdf8'
                            : '#0284c7'
                          : isDark
                            ? '#0369a1'
                            : '#7dd3fc'
                      }
                    />
                  )}
                  {/* Transparent hit target to scrub hour directly from chart */}
                  <rect
                    x={cx - stepX / 2}
                    y={0}
                    width={stepX}
                    height={plotBottom}
                    fill="transparent"
                    className="cursor-pointer"
                    onClick={() =>
                      setWeatherHour(
                        idx === 0 ? null : slotIndexToBstHour(detail.hourly_start, idx)
                      )
                    }
                  />
                </g>
              );
            })}

            {/* Apparent temperature polyline */}
            {points24.length > 1 && (
              <polyline
                fill="none"
                stroke={isDark ? '#f59e0b' : '#d97706'}
                strokeWidth="1.75"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={tempPolyline}
              />
            )}

            {/* Active point vertex dot */}
            {points24[activeSlot] && (() => {
              const pt = points24[activeSlot];
              const cx = padX + activeSlot * stepX;
              const norm = (pt.apparent_temperature - minTemp) / tempSpan;
              const cy = plotBottom - 10 - norm * (plotHeight - 20);
              return (
                <circle
                  cx={cx}
                  cy={cy}
                  r={3.2}
                  fill={isDark ? '#fbbf24' : '#b45309'}
                  stroke={isDark ? '#020617' : '#ffffff'}
                  strokeWidth="1.25"
                />
              );
            })()}

            {/* X-axis BST hour ticks */}
            {tickIndices.map((idx) => {
              const pt = points24[idx];
              if (!pt) return null;
              const x = padX + idx * stepX;
              const hour = getBstHourFromIso(pt.valid_at);
              const anchor = idx === 0 ? 'start' : idx === points24.length - 1 ? 'end' : 'middle';
              return (
                <text
                  key={pt.valid_at}
                  x={x}
                  y={svgHeight - 6}
                  textAnchor={anchor}
                  fontSize="9.5"
                  fill={isDark ? '#94a3b8' : '#64748b'}
                  className="font-mono tabular-nums"
                >
                  {formatShortBstHour(hour, language)}
                </text>
              );
            })}
          </svg>

          <div className="mt-1 flex items-center justify-between px-1 font-mono text-[10px] tabular-nums text-[var(--hud-text-muted)]">
            <span>
              {isBn ? 'বৃষ্টি (বার)' : 'Rain (bars)'}: ০–
              {formatWeatherNumber(maxPrecip, language, 1)} {mmUnit}
            </span>
            <span>
              {isBn ? 'অনুভূত (রেখা)' : 'Feels (line)'}:{' '}
              {formatWeatherNumber(minTemp, language, 0)}–
              {formatWeatherNumber(maxTemp, language, 0)}
              {tempUnit}
            </span>
          </div>
        </div>
      </section>

      {/* Non-blocking Cross-Link to Active District Official Alerts (ADM2_PCODE) */}
      {matchingAlerts.length > 0 && (
        <section
          data-testid="weather-active-alerts"
          className={cn(cardClass, 'space-y-2.5')}
        >
          <h3 className="flex items-center gap-2 border-b border-[var(--hud-border)] pb-2 text-xs font-semibold text-[var(--hud-text-muted)]">
            <AlertTriangle size={14} className="shrink-0 text-[var(--alert-high)]" aria-hidden="true" />
            <span>{t('weather.activeAlerts', language)}</span>
          </h3>

          <div className="space-y-2">
            {matchingAlerts.map((alert) => {
              const sevLevel = alertSeverityToLevel(alert.severity);
              const sevMeta = ALERT_SEVERITY_STYLE[alert.severity];
              const catMeta = ALERT_CATEGORY_STYLE[alert.alert_category];
              return (
                <button
                  key={alert.id}
                  type="button"
                  data-testid={`weather-alert-link-${alert.id}`}
                  onClick={() => openAlertDetail(alert.id, alert.coordinates)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-lg border p-3 text-left cursor-pointer transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]',
                    isDark
                      ? 'border-slate-800 bg-slate-950 hover:border-slate-700'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  )}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold"
                        style={alertSeverityStyle(sevLevel)}
                      >
                        <span aria-hidden="true">
                          {OFFICIAL_ALERT_SEVERITY_GLYPH[alert.severity]}
                        </span>
                        <span>{isBn ? sevMeta.label_bn : sevMeta.label_en}</span>
                      </span>
                      <span className="text-[10px] font-medium text-[var(--hud-text-muted)]">
                        {isBn ? catMeta.label_bn : catMeta.label_en}
                      </span>
                    </div>
                    <p className="truncate text-xs font-semibold text-[var(--hud-text)]">
                      {isBn
                        ? alert.headline_bn || alert.headline_en
                        : alert.headline_en || alert.headline_bn}
                    </p>
                  </div>
                  <ChevronRight
                    size={15}
                    className="shrink-0 text-[var(--hud-text-muted)]"
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
