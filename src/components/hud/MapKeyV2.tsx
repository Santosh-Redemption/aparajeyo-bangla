'use client';

import React, { useMemo } from 'react';
import { getDataStatus } from '@/config/dataStatus';
import {
  ALERT_SEVERITIES,
  ALERT_SEVERITY_STYLE,
  NEWS_CATEGORIES,
  NEWS_CATEGORY_STYLE,
} from '@/features/news';
import {
  COMFORT_TIERS,
  COMFORT_TIER_LABELS,
  RAIN_LEVELS,
  RAIN_LEVEL_LABELS,
} from '@/features/weather';
import { getNewsService } from '@/services/newsClient';
import {
  MAP_REGISTRY,
  getActiveKeyEntries,
  type MapRegistryEntry,
} from '@/features/map/registry';
import { FOOD_GROUPS } from '@/lib/foodGroups';
import {
  FOOD_GROUP_SVG_PATHS,
  TRAVEL_GLYPH_ORDER,
  TRAVEL_GLYPH_SVG_PATHS,
} from '@/components/map/icons';
import {
  WEATHER_RAIN_SCALE,
  WEATHER_TEMP_SCALE,
} from '@/components/map/layers/weather';
import { SEVERITY_GLYPH } from '@/lib/alerts';
import { useMapStore } from '@/store/useMapStore';
import { formatNumber, severityLabel, t, type MapCopyKey } from '@/i18n/map';
import type { SeverityLevel } from '@/types';

const SEVERITIES: readonly SeverityLevel[] = ['Critical', 'High', 'Advisory'];

export interface MapKeyV2Props {
  entries?: readonly MapRegistryEntry[];
}

/**
 * Contextual Map key driven by active, non-hidden entries in `MAP_REGISTRY`
 * (SPEC.md §2.5, §2.6, Chunk 17), drawn as the last section of the Layers menu:
 * - Absent on the plain map, when no active overlay or lens has key entries.
 * - Shows ONLY active entries + data credits.
 */
export default function MapKeyV2({ entries = MAP_REGISTRY }: MapKeyV2Props) {
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const lens = useMapStore((s) => s.lens);
  const overlays = useMapStore((s) => s.overlays);
  const weatherMetric = useMapStore((s) => s.weatherMetric);
  const foodPinsStatus = useMapStore((s) => s.foodPinsStatus);
  const travelPinsStatus = useMapStore((s) => s.travelPinsStatus);
  const travelShowNewsAlerts = useMapStore((s) => s.travelShowNewsAlerts);
  const alertsStatus = getDataStatus('alerts');

  const activeKeys = useMemo(
    () => getActiveKeyEntries({ lens, overlays, alertsStatus }, entries),
    [lens, overlays, alertsStatus, entries]
  );

  const isFoodOn = activeKeys.some((k) => k.kind === 'food');
  const isTravelOn = activeKeys.some((k) => k.kind === 'travel');
  // The registry has no key entry for news: its dots carry the category colours listed here
  const isNewsOn = lens === 'news' && getDataStatus('news') !== 'hidden';
  const isAlertsOn = activeKeys.some((k) => k.kind === 'alerts');
  const isWeatherOn = activeKeys.some((k) => k.kind === 'weather');
  const hasLiveNewsApi = getNewsService() !== null && alertsStatus === 'live';
  const isBn = language === 'bn';

  if (activeKeys.length === 0 && !isNewsOn) return null;

  const weatherScale =
    weatherMetric === 'temp' ? WEATHER_TEMP_SCALE[theme] : WEATHER_RAIN_SCALE[theme];

  return (
    <section data-testid="map-legend" aria-labelledby="map-key-title" className="flex flex-col gap-2 px-1">
      <h3 id="map-key-title" className="text-sm font-medium text-[var(--hud-text)]">
        {t('hud.legend', language)}
      </h3>

        <div
          data-testid="map-key-content"
          className="flex flex-col gap-3 text-xs text-[var(--hud-text)]"
        >
          {/* Weather key (dynamic Rain vs Feels-Like scale + bilingual BMD / comfort labels) */}
          {isWeatherOn && (
            <div data-testid="map-key-weather" className="flex flex-col gap-2">
              <span className="font-semibold" style={{ color: 'var(--map-brand)' }}>
                {t(
                  weatherMetric === 'temp'
                    ? 'weather.legendTempTitle'
                    : 'weather.legendRainTitle',
                  language
                )}
              </span>

              <div className="grid grid-cols-3 gap-1.5">
                {weatherScale.map((stop) => (
                  <div key={stop.value} className="flex items-center gap-1.5 min-w-0">
                    <span
                      aria-hidden="true"
                      className="inline-block h-3.5 w-3.5 shrink-0 rounded-[3px] border border-slate-900/20 dark:border-white/20"
                      style={{ backgroundColor: stop.color }}
                    />
                    <span className="truncate font-mono text-[11px] tabular-nums">
                      {isBn ? stop.labelBn : stop.labelEn}
                    </span>
                  </div>
                ))}
              </div>

              <div
                className="flex flex-wrap gap-1 border-t pt-2"
                style={{ borderColor: 'var(--hud-border)' }}
              >
                {weatherMetric === 'temp'
                  ? COMFORT_TIERS.map((tier) => (
                      <span
                        key={tier}
                        className="rounded border border-[var(--hud-border)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--hud-text-muted)]"
                      >
                        {COMFORT_TIER_LABELS[tier][language]}
                      </span>
                    ))
                  : RAIN_LEVELS.map((level) => (
                      <span
                        key={level}
                        className="rounded border border-[var(--hud-border)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--hud-text-muted)]"
                      >
                        {RAIN_LEVEL_LABELS[level][language]}
                      </span>
                    ))}
              </div>
            </div>
          )}

          {/* Alerts key (only when Alerts overlay is ON) */}
          {isAlertsOn && (
            <div
              data-testid="map-key-alerts"
              className="flex flex-col gap-1.5"
              style={
                isWeatherOn
                  ? {
                      borderTop: '1px solid var(--hud-border)',
                      paddingTop: '10px',
                    }
                  : undefined
              }
            >
              <span className="font-semibold text-[var(--hud-text-muted)]">
                {t('overlay.alerts', language)}
              </span>
              {hasLiveNewsApi
                ? ALERT_SEVERITIES.map((sev) => {
                    const meta = ALERT_SEVERITY_STYLE[sev];
                    return (
                      <div key={sev} className="flex items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold text-white"
                          style={{ backgroundColor: meta.color }}
                        >
                          {meta.glyph}
                        </span>
                        <span className="font-medium">
                          {isBn ? meta.label_bn : meta.label_en}
                        </span>
                      </div>
                    );
                  })
                : SEVERITIES.map((sev) => {
                    const colorVar =
                      sev === 'Critical'
                        ? 'var(--alert-critical)'
                        : sev === 'High'
                          ? 'var(--alert-high)'
                          : 'var(--alert-advisory)';
                    const shapeClass =
                      sev === 'Critical'
                        ? 'rounded-full'
                        : sev === 'High'
                          ? 'rotate-45 rounded-[3px]'
                          : 'rounded-[4px]';
                    return (
                      <div key={sev} className="flex items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center text-[10px] font-extrabold text-white dark:text-slate-950 ${shapeClass}`}
                          style={{ backgroundColor: colorVar }}
                        >
                          <span className={sev === 'High' ? '-rotate-45' : undefined}>
                            {SEVERITY_GLYPH[sev]}
                          </span>
                        </span>
                        <span className="font-medium">{severityLabel(sev, language)}</span>
                      </div>
                    );
                  })}
            </div>
          )}

          {/* News key (only in the News lens): one colour per category */}
          {isNewsOn && (
            <div
              data-testid="map-key-news"
              className="flex flex-col gap-1.5"
              style={
                isAlertsOn || isWeatherOn
                  ? { borderTop: '1px solid var(--hud-border)', paddingTop: '10px' }
                  : undefined
              }
            >
              <span className="font-semibold" style={{ color: 'var(--lens-news)' }}>
                {t('lens.news', language)}
              </span>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                {NEWS_CATEGORIES.map((category) => {
                  const meta = NEWS_CATEGORY_STYLE[category];
                  return (
                    <div key={category} className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: meta.color }}
                      />
                      <span className="min-w-0 font-medium">
                        {isBn ? meta.label_bn : meta.label_en}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Food key (only when Food lens is active) */}
          {isFoodOn && (
            <div
              data-testid="map-key-food"
              className="flex flex-col gap-2"
              style={
                isAlertsOn
                  ? {
                      borderTop: '1px solid var(--hud-border)',
                      paddingTop: '10px',
                    }
                  : undefined
              }
            >
              <span className="font-semibold" style={{ color: 'var(--lens-food)' }}>
                {t('lens.food', language)}
              </span>

              {/* Pin, Cluster, Video badge */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="inline-block h-4 w-4 shrink-0 rounded-full border-2 border-white shadow-sm"
                    style={{ backgroundColor: 'var(--lens-food)' }}
                  />
                  <span>{t('food.key.pin', language)}</span>
                </div>

                <div className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-white text-[10px] font-bold text-white dark:text-slate-950 tabular-nums"
                    style={{ backgroundColor: 'var(--lens-food)' }}
                  >
                    {formatNumber(12, language)}
                  </span>
                  <span>{t('food.key.cluster', language)}</span>
                </div>

                <div className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--hud-text)] text-[8px] text-[var(--bg-primary)]"
                  >
                    ▶
                  </span>
                  <span>{t('food.key.videoBadge', language)}</span>
                </div>
              </div>

              {/* Group glyphs */}
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1">
                {FOOD_GROUPS.map((group) => (
                  <div key={group.id} className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white dark:text-slate-950"
                      style={{ backgroundColor: 'var(--lens-food)' }}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="12"
                        height="12"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        {FOOD_GROUP_SVG_PATHS[group.id].map((d) => (
                          <path key={d} d={d} />
                        ))}
                      </svg>
                    </span>
                    <span className="min-w-0 font-medium">
                      {t(group.labelKey, language)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Travel key (only when Travel lens is active) */}
          {isTravelOn && (
            <div
              data-testid="map-key-travel"
              className="flex flex-col gap-2"
              style={
                isAlertsOn || isFoodOn
                  ? {
                      borderTop: '1px solid var(--hud-border)',
                      paddingTop: '10px',
                    }
                  : undefined
              }
            >
              <span className="font-semibold" style={{ color: 'var(--lens-travel)' }}>
                {t('lens.travel', language)}
              </span>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="inline-block h-4 w-4 shrink-0 rounded-full border-2 border-white shadow-sm"
                    style={{ backgroundColor: 'var(--lens-travel)' }}
                  />
                  <span>{t('travel.key.pin', language)}</span>
                </div>

                <div className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-white text-[10px] font-bold text-white dark:text-slate-950 tabular-nums"
                    style={{ backgroundColor: 'var(--lens-travel)' }}
                  >
                    {formatNumber(12, language)}
                  </span>
                  <span>{t('travel.key.cluster', language)}</span>
                </div>

                <div className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--hud-text)] text-[8px] text-[var(--bg-primary)]"
                  >
                    ▶
                  </span>
                  <span>{t('travel.key.videoBadge', language)}</span>
                </div>

                {travelShowNewsAlerts && (
                  <div className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="inline-block h-4 w-4 shrink-0 rounded-full border-2 border-amber-400 bg-sky-600 shadow-sm"
                    />
                    <span>{t('travel.key.newsAlert', language)}</span>
                  </div>
                )}
              </div>

              {/* Category group glyphs */}
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1">
                {TRAVEL_GLYPH_ORDER.map((glyphId) => (
                  <div key={glyphId} className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white dark:text-slate-950"
                      style={{ backgroundColor: 'var(--lens-travel)' }}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="12"
                        height="12"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        {TRAVEL_GLYPH_SVG_PATHS[glyphId].map((d) => (
                          <path key={d} d={d} />
                        ))}
                      </svg>
                    </span>
                    <span className="min-w-0 font-medium">
                      {t(`travel.key.glyph.${glyphId}` as MapCopyKey, language)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Data credits footer */}
          {isWeatherOn && (
            <div
              className="border-t pt-2 text-[11px] leading-snug text-[var(--hud-text-muted)]"
              style={{ borderColor: 'var(--hud-border)' }}
            >
              {t('weather.credits', language)}
            </div>
          )}

          {isFoodOn && (
            <div
              className="border-t pt-2 text-[11px] leading-snug text-[var(--hud-text-muted)]"
              style={{ borderColor: 'var(--hud-border)' }}
            >
              {foodPinsStatus.attributionText || t('food.key.credits', language)}
            </div>
          )}

          {isTravelOn && (
            <div
              className="border-t pt-2 text-[11px] leading-snug text-[var(--hud-text-muted)]"
              style={{ borderColor: 'var(--hud-border)' }}
            >
              {travelPinsStatus.attributionText || t('travel.key.credits', language)}
            </div>
          )}
        </div>
    </section>
  );
}
