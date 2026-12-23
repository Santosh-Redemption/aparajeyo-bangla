'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, Map as MapGlyph } from 'lucide-react';
import { cn } from '@/lib/utils';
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
import {
  NEWS_CATEGORY_PIN_FILL,
  NEWS_PIN_PALETTE,
} from '@/components/map/newsIcons';
import { NewsCategoryIcon } from '@/components/news/NewsCategoryIcon';
import { SEVERITY_GLYPH } from '@/lib/alerts';
import { useMapStore } from '@/store/useMapStore';
import { formatNumber, severityLabel, t, type MapCopyKey } from '@/i18n/map';
import type { SeverityLevel } from '@/types';

const SEVERITIES: readonly SeverityLevel[] = ['Critical', 'High', 'Advisory'];

/** One marker row: a fixed 24px icon column (centred on the first line) and a wrapping label. */
function KeyRow({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-x-2">
      <span aria-hidden="true" className="flex h-5 w-6 items-center justify-center">
        {icon}
      </span>
      <span className="min-w-0 text-xs leading-5 font-medium">{children}</span>
    </div>
  );
}

/** Divider between the key's lens blocks. */
const KEY_BLOCK_DIVIDER = 'border-t border-[var(--hud-border)] pt-3';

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
  // The registry has no key entry for news: its Broadsheet Ink pins carry the category fills and silhouettes listed here
  const isNewsOn = lens === 'news' && getDataStatus('news') !== 'hidden';
  const isAlertsOn = activeKeys.some((k) => k.kind === 'alerts');
  const isWeatherOn = activeKeys.some((k) => k.kind === 'weather');
  const hasLiveNewsApi = getNewsService() !== null && alertsStatus === 'live';
  const isBn = language === 'bn';
  const [open, setOpen] = useState(false);

  if (activeKeys.length === 0 && !isNewsOn) return null;

  const blockNames = [
    isWeatherOn && t('lens.weather', language),
    isAlertsOn && t('overlay.alerts', language),
    isNewsOn && t('lens.news', language),
    isFoodOn && t('lens.food', language),
    isTravelOn && t('lens.travel', language),
  ].filter((name): name is string => Boolean(name));
  const pill = blockNames.length === 1 ? blockNames[0] : formatNumber(blockNames.length, language);

  const weatherScale =
    weatherMetric === 'temp' ? WEATHER_TEMP_SCALE[theme] : WEATHER_RAIN_SCALE[theme];
  const newsPalette = NEWS_PIN_PALETTE[theme];
  const pinFills = NEWS_CATEGORY_PIN_FILL[theme];
  const travelAlertMiniPin = (
    <span className="relative inline-flex h-4 w-4 items-center justify-center">
      <span
        className="inline-block h-3.5 w-3.5 rounded-[4px]"
        style={{
          backgroundColor: pinFills.transport,
          border: `1.5px solid ${newsPalette.rim}`,
        }}
      />
      <span
        className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full"
        style={{
          backgroundColor: newsPalette.alertPip,
          border: `1.5px solid ${newsPalette.rim}`,
        }}
      />
    </span>
  );

  return (
    <section data-testid="map-legend" aria-labelledby="map-key-title" className="flex flex-col">
      <h3 id="map-key-title" className="m-0">
        <button
          type="button"
          data-testid="map-key-toggle"
          aria-expanded={open}
          aria-controls="map-key-content"
          onClick={() => setOpen((prev) => !prev)}
          className={cn(
            'flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-[var(--radius-hud-control)] px-1 text-left text-sm font-medium text-[var(--hud-text)]',
            'transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 dark:hover:bg-white/10',
            'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--map-brand)]'
          )}
        >
          <MapGlyph size={16} aria-hidden="true" className="shrink-0 text-[var(--hud-text-muted)]" />
          <span className="min-w-0 flex-1 truncate">{t('hud.legend', language)}</span>
          <span className="shrink-0 rounded-full bg-slate-900/8 px-2 py-0.5 text-xs font-semibold text-[var(--hud-text-muted)] tabular-nums dark:bg-white/10">
            {pill}
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={cn(
              'shrink-0 text-[var(--hud-text-muted)] transition-transform duration-[var(--motion-fast)]',
              open && 'rotate-180'
            )}
          />
        </button>
      </h3>

      {open && (
        <div
          id="map-key-content"
          data-testid="map-key-content"
          className="custom-scrollbar flex max-h-[min(46dvh,22rem)] flex-col gap-3 overflow-y-auto overscroll-contain px-1 pt-2 pb-1 text-xs text-[var(--hud-text)]"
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

              <div className="grid grid-cols-3 gap-x-2 gap-y-1.5">
                {weatherScale.map((stop) => (
                  <div key={stop.value} className="flex min-w-0 items-center gap-1.5">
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

              <div className="flex flex-wrap gap-1 border-t border-[var(--hud-border)] pt-2">
                {(weatherMetric === 'temp'
                  ? COMFORT_TIERS.map((tier) => [tier, COMFORT_TIER_LABELS[tier][language]] as const)
                  : RAIN_LEVELS.map((level) => [level, RAIN_LEVEL_LABELS[level][language]] as const)
                ).map(([id, label]) => (
                  <span
                    key={id}
                    className="rounded border border-[var(--hud-border)] px-1.5 py-0.5 text-[10px] leading-4 font-medium text-[var(--hud-text-muted)]"
                  >
                    {label}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Alerts key (only when Alerts overlay is ON) */}
          {isAlertsOn && (
            <div
              data-testid="map-key-alerts"
              className={cn('flex flex-col gap-1.5', isWeatherOn && KEY_BLOCK_DIVIDER)}
            >
              <span className="font-semibold text-[var(--hud-text-muted)]">
                {t('overlay.alerts', language)}
              </span>
              {hasLiveNewsApi
                ? ALERT_SEVERITIES.map((sev) => {
                    const meta = ALERT_SEVERITY_STYLE[sev];
                    return (
                      <KeyRow
                        key={sev}
                        icon={
                          <span
                            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-extrabold text-white"
                            style={{ backgroundColor: meta.color }}
                          >
                            {meta.glyph}
                          </span>
                        }
                      >
                        {isBn ? meta.label_bn : meta.label_en}
                      </KeyRow>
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
                      <KeyRow
                        key={sev}
                        icon={
                          <span
                            className={`inline-flex h-5 w-5 items-center justify-center text-[10px] font-extrabold text-white dark:text-slate-950 ${shapeClass}`}
                            style={{ backgroundColor: colorVar }}
                          >
                            <span className={sev === 'High' ? '-rotate-45' : undefined}>
                              {SEVERITY_GLYPH[sev]}
                            </span>
                          </span>
                        }
                      >
                        {severityLabel(sev, language)}
                      </KeyRow>
                    );
                  })}
            </div>
          )}

          {/* News key (only in the News lens): Broadsheet Ink pin anatomy + 9 category icons */}
          {isNewsOn && (
            <div
              data-testid="map-key-news"
              className={cn('flex flex-col gap-2', (isAlertsOn || isWeatherOn) && KEY_BLOCK_DIVIDER)}
            >
              <span className="font-semibold" style={{ color: 'var(--lens-news)' }}>
                {t('lens.news', language)}
              </span>

              <div className="flex flex-col gap-1.5">
                <KeyRow
                  icon={
                    <svg
                      viewBox="0 0 16 18"
                      width="16"
                      height="18"
                      aria-hidden="true"
                      className="drop-shadow-xs"
                    >
                      <path
                        d="M8 17C5.4 13.7 2 10.6 2 7a6 6 0 1 1 12 0c0 3.6-3.4 6.7-6 10Z"
                        fill={pinFills.politics}
                        stroke={newsPalette.rim}
                        strokeWidth="1.5"
                        strokeLinejoin="round"
                      />
                    </svg>
                  }
                >
                  {t('news.key.exact', language)}
                </KeyRow>
                <KeyRow
                  icon={
                    <span
                      className="inline-block h-3.5 w-3.5 rounded-[4px] shadow-xs"
                      style={{
                        backgroundColor: pinFills.politics,
                        border: `1.5px solid ${newsPalette.rim}`,
                      }}
                    />
                  }
                >
                  {t('news.key.upazila', language)}
                </KeyRow>
                <KeyRow
                  icon={
                    <svg
                      viewBox="0 0 22 22"
                      width="18"
                      height="18"
                      aria-hidden="true"
                      className="drop-shadow-xs"
                    >
                      <rect
                        x="2"
                        y="2"
                        width="18"
                        height="18"
                        rx="4"
                        fill="#172026"
                        stroke={newsPalette.rim}
                        strokeWidth="1.5"
                      />
                      <rect
                        x="3.75"
                        y="3.75"
                        width="14.5"
                        height="14.5"
                        rx="2.6"
                        fill="none"
                        stroke={theme === 'dark' ? '#c9a875' : '#8d7a5e'}
                        strokeWidth="0.75"
                      />
                      <path
                        d="M11 6.2 15.8 9H6.2Z"
                        fill={theme === 'dark' ? '#f4f1ea' : '#ffffff'}
                      />
                      <rect
                        x="6"
                        y="9"
                        width="10"
                        height="1.1"
                        fill={theme === 'dark' ? '#f4f1ea' : '#ffffff'}
                      />
                      <rect
                        x="6.7"
                        y="10.2"
                        width="1.3"
                        height="3.9"
                        fill={theme === 'dark' ? '#f4f1ea' : '#ffffff'}
                      />
                      <rect
                        x="9.2"
                        y="10.2"
                        width="1.3"
                        height="3.9"
                        fill={theme === 'dark' ? '#f4f1ea' : '#ffffff'}
                      />
                      <rect
                        x="11.5"
                        y="10.2"
                        width="1.3"
                        height="3.9"
                        fill={theme === 'dark' ? '#f4f1ea' : '#ffffff'}
                      />
                      <rect
                        x="14"
                        y="10.2"
                        width="1.3"
                        height="3.9"
                        fill={theme === 'dark' ? '#f4f1ea' : '#ffffff'}
                      />
                      <rect
                        x="5.5"
                        y="14.2"
                        width="11"
                        height="1.2"
                        fill={theme === 'dark' ? '#f4f1ea' : '#ffffff'}
                      />
                    </svg>
                  }
                >
                  {t('news.key.dcOffice', language)}
                </KeyRow>
                <KeyRow
                  icon={
                    <span className="relative inline-flex h-4 w-4 items-center justify-center">
                      <span
                        className="inline-block h-3 w-3 rotate-45 rounded-[2px] shadow-xs"
                        style={{
                          backgroundColor: pinFills.politics,
                          border: `1.5px solid ${newsPalette.rim}`,
                        }}
                      />
                      <span
                        className="absolute -top-0.5 -right-1 h-2.5 min-w-2.5 rounded-full px-0.5 text-[7px] leading-2.5 font-bold tabular-nums"
                        style={{
                          backgroundColor: theme === 'dark' ? '#f4f1ea' : '#172026',
                          color: theme === 'dark' ? '#172026' : '#ffffff',
                          border: `1px solid ${theme === 'dark' ? '#161e27' : '#ffffff'}`,
                        }}
                      />
                    </span>
                  }
                >
                  {t('news.key.orbitBeat', language)}
                </KeyRow>
                <KeyRow icon={travelAlertMiniPin}>
                  {t('news.key.travelAlert', language)}
                </KeyRow>
                <KeyRow
                  icon={
                    <span
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold tabular-nums"
                      style={{
                        backgroundColor: newsPalette.clusterFill,
                        color: newsPalette.clusterText,
                        border: `2px solid ${newsPalette.clusterRing}`,
                      }}
                    >
                      {formatNumber(12, language)}
                    </span>
                  }
                >
                  {t('news.key.cluster', language)}
                </KeyRow>
              </div>

              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-[var(--hud-border)] pt-2">
                {NEWS_CATEGORIES.map((category) => {
                  const meta = NEWS_CATEGORY_STYLE[category];
                  return (
                    <KeyRow
                      key={category}
                      icon={
                        <span
                          className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] shadow-xs"
                          style={{
                            backgroundColor: pinFills[category],
                            border: `1.5px solid ${newsPalette.rim}`,
                            color: newsPalette.glyph,
                          }}
                        >
                          <NewsCategoryIcon category={category} size={12} />
                        </span>
                      }
                    >
                      {isBn ? meta.label_bn : meta.label_en}
                    </KeyRow>
                  );
                })}
              </div>
            </div>
          )}

          {/* Food key (only when Food lens is active) */}
          {isFoodOn && (
            <div
              data-testid="map-key-food"
              className={cn('flex flex-col gap-2', (isAlertsOn || isWeatherOn) && KEY_BLOCK_DIVIDER)}
            >
              <span className="font-semibold" style={{ color: 'var(--lens-food)' }}>
                {t('lens.food', language)}
              </span>

              <div className="flex flex-col gap-1.5">
                <KeyRow
                  icon={
                    <span
                      className="inline-block h-4 w-4 rounded-full border-2 border-white shadow-sm"
                      style={{ backgroundColor: 'var(--lens-food)' }}
                    />
                  }
                >
                  {t('food.key.pin', language)}
                </KeyRow>
                <KeyRow
                  icon={
                    <span
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full border-2 border-white text-[10px] font-bold text-white tabular-nums dark:text-slate-950"
                      style={{ backgroundColor: 'var(--lens-food)' }}
                    >
                      {formatNumber(12, language)}
                    </span>
                  }
                >
                  {t('food.key.cluster', language)}
                </KeyRow>
                <KeyRow
                  icon={
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[var(--hud-text)] text-[8px] text-[var(--bg-primary)]">
                      ▶
                    </span>
                  }
                >
                  {t('food.key.videoBadge', language)}
                </KeyRow>
              </div>

              {/* Group glyphs */}
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-[var(--hud-border)] pt-2">
                {FOOD_GROUPS.map((group) => (
                  <KeyRow
                    key={group.id}
                    icon={
                      <span
                        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-white dark:text-slate-950"
                        style={{ backgroundColor: 'var(--lens-food)' }}
                      >
                        <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">
                          {FOOD_GROUP_SVG_PATHS[group.id].map((d) => (
                            <path key={d} d={d} />
                          ))}
                        </svg>
                      </span>
                    }
                  >
                    {t(group.labelKey, language)}
                  </KeyRow>
                ))}
              </div>
            </div>
          )}

          {/* Travel key (only when Travel lens is active) */}
          {isTravelOn && (
            <div
              data-testid="map-key-travel"
              className={cn('flex flex-col gap-2', (isAlertsOn || isWeatherOn || isFoodOn) && KEY_BLOCK_DIVIDER)}
            >
              <span className="font-semibold" style={{ color: 'var(--lens-travel)' }}>
                {t('lens.travel', language)}
              </span>

              <div className="flex flex-col gap-1.5">
                <KeyRow
                  icon={
                    <span
                      className="inline-block h-4 w-4 rounded-full border-2 border-white shadow-sm"
                      style={{ backgroundColor: 'var(--lens-travel)' }}
                    />
                  }
                >
                  {t('travel.key.pin', language)}
                </KeyRow>
                <KeyRow
                  icon={
                    <span
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full border-2 border-white text-[10px] font-bold text-white tabular-nums dark:text-slate-950"
                      style={{ backgroundColor: 'var(--lens-travel)' }}
                    >
                      {formatNumber(12, language)}
                    </span>
                  }
                >
                  {t('travel.key.cluster', language)}
                </KeyRow>
                <KeyRow
                  icon={
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[var(--hud-text)] text-[8px] text-[var(--bg-primary)]">
                      ▶
                    </span>
                  }
                >
                  {t('travel.key.videoBadge', language)}
                </KeyRow>
                {travelShowNewsAlerts && (
                  <KeyRow icon={travelAlertMiniPin}>
                    {t('travel.key.newsAlert', language)}
                  </KeyRow>
                )}
              </div>

              {/* Category group glyphs */}
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-[var(--hud-border)] pt-2">
                {TRAVEL_GLYPH_ORDER.map((glyphId) => (
                  <KeyRow
                    key={glyphId}
                    icon={
                      <span
                        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-white dark:text-slate-950"
                        style={{ backgroundColor: 'var(--lens-travel)' }}
                      >
                        <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">
                          {TRAVEL_GLYPH_SVG_PATHS[glyphId].map((d) => (
                            <path key={d} d={d} />
                          ))}
                        </svg>
                      </span>
                    }
                  >
                    {t(`travel.key.glyph.${glyphId}` as MapCopyKey, language)}
                  </KeyRow>
                ))}
              </div>
            </div>
          )}

          {/* Data credits footer */}
          {(isWeatherOn || isFoodOn || isTravelOn) && (
            <div className="flex flex-col gap-1 border-t border-[var(--hud-border)] pt-2 text-[11px] leading-snug text-[var(--hud-text-muted)]">
              {isWeatherOn && <p>{t('weather.credits', language)}</p>}
              {isFoodOn && <p>{foodPinsStatus.attributionText || t('food.key.credits', language)}</p>}
              {isTravelOn && (
                <p>{travelPinsStatus.attributionText || t('travel.key.credits', language)}</p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
