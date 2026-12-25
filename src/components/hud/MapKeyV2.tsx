'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Map as MapGlyph } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getDataStatus } from '@/config/dataStatus';
import {
  ALERT_CATEGORIES,
  ALERT_CATEGORY_STYLE,
  ALERT_SEVERITIES,
  ALERT_SEVERITY_STYLE,
  NEWS_CATEGORIES,
  NEWS_CATEGORY_STYLE,
} from '@/features/news';
import {
  FOOD_CATEGORIES,
  SUGGESTED_CATEGORY_STYLE,
} from '@/features/food';
import {
  TRAVEL_CATEGORIES,
  TRAVEL_CATEGORY_LABELS,
} from '@/features/travel';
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
import {
  FOOD_CATEGORY_PIN_FILL,
  FOOD_CATEGORY_SILHOUETTES,
} from '@/components/map/foodIcons';
import {
  TRAVEL_CATEGORY_PIN_FILL,
  TRAVEL_CATEGORY_SILHOUETTES,
} from '@/components/map/travelIcons';
import {
  ALERT_CATEGORY_SILHOUETTES,
  ALERT_SEVERITY_META_V3,
  ALERT_SEVERITY_PIN_FILL,
} from '@/components/map/alertIcons';
import type { PinSilhouette } from '@/components/map/pinCanvasPrimitives';
import {
  WEATHER_RAIN_SCALE,
  WEATHER_TEMP_SCALE,
} from '@/components/map/layers/weather';
import {
  NEWS_CATEGORY_PIN_FILL,
  NEWS_PIN_PALETTE,
} from '@/components/map/newsIcons';
import { shouldUseCrisisClusterMode } from '@/components/map/crisisLayout';
import { getDevelopingEventAccentColor } from '@/components/map/layers/developingEvent';
import { NewsCategoryIcon } from '@/components/news/NewsCategoryIcon';
import { SEVERITY_GLYPH } from '@/lib/alerts';
import { useMapStore } from '@/store/useMapStore';
import { formatNumber, severityLabel, t } from '@/i18n/map';
import type { SeverityLevel, Theme } from '@/types';
import {
  computeLeftRailOffsetPx,
  hasActiveMapKey,
  MAP_KEY_DRAWER_WIDTH_PX,
  MAP_KEY_RAIL_GAP_PX,
} from './mapKeyHelpers';

export {
  computeLeftRailOffsetPx,
  hasActiveMapKey,
  MAP_KEY_DRAWER_WIDTH_PX,
  MAP_KEY_RAIL_GAP_PX,
};

const SEVERITIES: readonly SeverityLevel[] = ['Critical', 'High', 'Advisory'];

const FROSTED_CLUSTER_STYLE: Readonly<
  Record<Theme, { fill: string; ring: string; text: string; alertDot: string; alertRim: string }>
> = {
  light: {
    fill: '#f8fafc',
    ring: '#1e293b',
    text: '#0f172a',
    alertDot: '#dc2626',
    alertRim: '#ffffff',
  },
  dark: {
    fill: '#161e27',
    ring: '#cbd5e1',
    text: '#f8fafc',
    alertDot: '#f87171',
    alertRim: '#f1f5f9',
  },
};

const TEARDROP_PATH_D = 'M8 17C5.4 13.7 2 10.6 2 7a6 6 0 1 1 12 0c0 3.6-3.4 6.7-6 10Z';

function SilhouetteSvg({ silhouette, size = 12 }: { silhouette: PinSilhouette; size?: number }) {
  return (
    <svg
      viewBox={silhouette.viewBox}
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
    >
      {silhouette.paths.map((p, idx) => (
        <path key={idx} d={p.d} fillRule={p.fillRule} />
      ))}
    </svg>
  );
}

function Direction3TeardropIcon({ fill, rim }: { fill: string; rim: string }) {
  return (
    <svg
      viewBox="0 0 16 18"
      width="16"
      height="18"
      aria-hidden="true"
      className="drop-shadow-xs"
    >
      <path
        d={TEARDROP_PATH_D}
        fill={fill}
        stroke={rim}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FrostedClusterBadge({
  count,
  theme,
  showAlertPip = false,
}: {
  count: string;
  theme: Theme;
  showAlertPip?: boolean;
}) {
  const palette = FROSTED_CLUSTER_STYLE[theme];
  return (
    <span className="relative inline-flex h-5 w-5 items-center justify-center">
      <span
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold tabular-nums"
        style={{
          backgroundColor: palette.fill,
          color: palette.text,
          border: `2px solid ${palette.ring}`,
        }}
      >
        {count}
      </span>
      {showAlertPip && (
        <span
          className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full"
          style={{
            backgroundColor: palette.alertDot,
            border: `1.5px solid ${palette.alertRim}`,
          }}
        />
      )}
    </span>
  );
}

function VideoPipBadge({ theme }: { theme: Theme }) {
  const bg = theme === 'dark' ? '#f4f1ea' : '#172026';
  const fg = theme === 'dark' ? '#172026' : '#f4f1ea';
  const rim = theme === 'dark' ? '#161e27' : '#ffffff';
  return (
    <span
      className="inline-flex h-4 w-4 items-center justify-center rounded-full shadow-xs"
      style={{
        backgroundColor: bg,
        border: `1.5px solid ${rim}`,
      }}
    >
      <svg viewBox="0 0 10 10" width="8" height="8" fill={fg} aria-hidden="true">
        <path d="M3 2 8.2 5 3 8Z" />
      </svg>
    </span>
  );
}

function StreetStackBadge({ fill, rim, theme }: { fill: string; rim: string; theme: Theme }) {
  const peekFill = theme === 'dark' ? '#334155' : '#475569';
  const pillFill = theme === 'dark' ? '#f4f1ea' : '#172026';
  const pillRim = theme === 'dark' ? '#161e27' : '#ffffff';
  return (
    <span className="relative inline-flex h-5 w-6 items-center justify-center">
      <span
        className="absolute left-0.5 h-3 w-3 rounded-full"
        style={{ backgroundColor: peekFill, border: `1px solid ${rim}` }}
      />
      <span
        className="absolute right-0.5 h-3 w-3 rounded-full"
        style={{ backgroundColor: peekFill, border: `1px solid ${rim}` }}
      />
      <span
        className="relative h-3.5 w-3.5 rounded-full shadow-xs"
        style={{ backgroundColor: fill, border: `1.5px solid ${rim}` }}
      />
      <span
        className="absolute -top-0.5 right-0 h-2 w-2 rounded-full"
        style={{ backgroundColor: pillFill, border: `1px solid ${pillRim}` }}
      />
    </span>
  );
}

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
  variant?: 'inline' | 'drawer';
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Maximum height (px) for the expanded lower-left desktop drawer (~25% of viewport). */
  maxHeightPx?: number;
}

/**
 * Contextual Map key driven by active, non-hidden entries in `MAP_REGISTRY`
 * (SPEC.md §2.5, §2.6, Chunk 17):
 * - Absent on the plain map, when no active overlay or lens has key entries.
 * - Shows ONLY active entries + data credits.
 * - `variant="inline"` renders inside mobile `LayersMenu`.
 * - `variant="drawer"` renders the lower-left ~1/4-height foldable drawer on `>= 768px`.
 */
export default function MapKeyV2({
  entries = MAP_REGISTRY,
  variant = 'inline',
  open,
  defaultOpen,
  onOpenChange,
  maxHeightPx,
}: MapKeyV2Props) {
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const lens = useMapStore((s) => s.lens);
  const overlays = useMapStore((s) => s.overlays);
  const weatherMetric = useMapStore((s) => s.weatherMetric);
  const foodPinsStatus = useMapStore((s) => s.foodPinsStatus);
  const travelPinsStatus = useMapStore((s) => s.travelPinsStatus);
  const travelShowNewsAlerts = useMapStore((s) => s.travelShowNewsAlerts);
  const activeDevelopingEventId = useMapStore((s) => s.activeDevelopingEventId);
  const activeDevelopingEventDetail = useMapStore((s) => s.activeDevelopingEventDetail);
  const selectedEventBstDate = useMapStore((s) => s.selectedEventBstDate);
  const eventMapView = useMapStore((s) => s.eventMapView);
  const alertsStatus = getDataStatus('alerts');

  const activeKeys = useMemo(
    () => getActiveKeyEntries({ lens, overlays, alertsStatus }, entries),
    [lens, overlays, alertsStatus, entries]
  );

  const isFoodOn = activeKeys.some((k) => k.kind === 'food');
  const isTravelOn = activeKeys.some((k) => k.kind === 'travel');
  // The registry has no key entry for news: its Broadsheet Ink pins carry the category fills and silhouettes listed here
  const isNewsOn = lens === 'news' && getDataStatus('news') !== 'hidden';
  const isCrisisKeyActive = Boolean(
    isNewsOn &&
      activeDevelopingEventId &&
      shouldUseCrisisClusterMode(activeDevelopingEventDetail, selectedEventBstDate, eventMapView)
  );
  const isCrisisTrending = activeDevelopingEventDetail?.sensitivity_tier === 'trending';
  const eventAccentColor = getDevelopingEventAccentColor(
    activeDevelopingEventDetail?.sensitivity_tier,
    theme
  );
  const isAlertsOn = activeKeys.some((k) => k.kind === 'alerts');
  const isWeatherOn = activeKeys.some((k) => k.kind === 'weather');
  const hasLiveNewsApi = getNewsService() !== null && alertsStatus === 'live';
  const isBn = language === 'bn';
  const [internalOpen, setInternalOpen] = useState(defaultOpen ?? variant === 'drawer');
  const isOpen = open ?? internalOpen;
  const setOpen = (next: boolean) => {
    if (open === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  };

  if (activeKeys.length === 0 && !isNewsOn) return null;

  const hasCredits = isWeatherOn || isFoodOn || isTravelOn;

  const blockNames = [
    isWeatherOn && t('lens.weather', language),
    isAlertsOn && t('overlay.alerts', language),
    isNewsOn && t('lens.news', language),
    isFoodOn && t('lens.food', language),
    isTravelOn && t('lens.travel', language),
  ].filter((name): name is string => Boolean(name));
  const pill = blockNames.length === 1 ? blockNames[0] : formatNumber(blockNames.length, language);
  const showBlockHeading = !(variant === 'drawer' && blockNames.length === 1);

  const weatherScale =
    weatherMetric === 'temp' ? WEATHER_TEMP_SCALE[theme] : WEATHER_RAIN_SCALE[theme];
  const newsPalette = NEWS_PIN_PALETTE[theme];
  const pinFills = NEWS_CATEGORY_PIN_FILL[theme];
  const foodFills = FOOD_CATEGORY_PIN_FILL[theme];
  const travelFills = TRAVEL_CATEGORY_PIN_FILL[theme];
  const alertFills = ALERT_SEVERITY_PIN_FILL[theme];
  const pinRim = theme === 'dark' ? '#f1f5f9' : '#ffffff';
  const alertCategorySwatchBg = theme === 'dark' ? '#334155' : '#172026';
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

  const keyBlocks = (
    <>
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
              {showBlockHeading && (
                <span className="font-semibold text-[var(--hud-text-muted)]">
                  {t('overlay.alerts', language)}
                </span>
              )}
              {hasLiveNewsApi ? (
                <>
                  <div className="flex flex-col gap-1.5">
                    {ALERT_SEVERITIES.map((sev) => {
                      const meta = ALERT_SEVERITY_META_V3[sev];
                      const style = ALERT_SEVERITY_STYLE[sev];
                      const fill = alertFills[sev];
                      return (
                        <KeyRow
                          key={sev}
                          icon={
                            <span
                              className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-extrabold text-white shadow-xs"
                              style={{
                                backgroundColor: fill,
                                border: `1.5px solid ${pinRim}`,
                                boxShadow: meta.halo
                                  ? `0 0 0 2px ${theme === 'dark' ? 'rgba(248,113,113,0.28)' : 'rgba(185,28,28,0.2)'}`
                                  : undefined,
                              }}
                            >
                              {meta.glyph}
                            </span>
                          }
                        >
                          {isBn ? style.label_bn : style.label_en}
                        </KeyRow>
                      );
                    })}
                  </div>

                  <div className="flex flex-col gap-1.5 border-t border-[var(--hud-border)] pt-2">
                    <KeyRow
                      icon={<Direction3TeardropIcon fill={alertFills.severe} rim={pinRim} />}
                    >
                      {isBn ? 'সুনির্দিষ্ট স্থান' : 'Exact location'}
                    </KeyRow>
                    <KeyRow
                      icon={
                        <span
                          className="inline-block h-3.5 w-3.5 rounded-[4px] shadow-xs"
                          style={{
                            backgroundColor: alertFills.severe,
                            border: `1.5px solid ${pinRim}`,
                          }}
                        />
                      }
                    >
                      {isBn ? 'জেলা-ব্যাপী' : 'District-wide'}
                    </KeyRow>
                    <KeyRow
                      icon={
                        <span
                          className="inline-block h-3.5 w-3.5 rotate-45 rounded-[3px] shadow-xs"
                          style={{
                            backgroundColor: alertFills.severe,
                            border: `1.5px solid ${pinRim}`,
                          }}
                        />
                      }
                    >
                      {isBn ? 'জাতীয়' : 'National'}
                    </KeyRow>
                    <KeyRow
                      icon={
                        <FrostedClusterBadge
                          count={formatNumber(12, language)}
                          theme={theme}
                          showAlertPip
                        />
                      }
                    >
                      {isBn
                        ? 'একাধিক সতর্কতা (লাল বিন্দু: অন্তত একটি গুরুতর)'
                        : 'Several alerts (red dot: at least one is severe)'}
                    </KeyRow>
                    <KeyRow
                      icon={
                        <StreetStackBadge
                          fill={alertFills.severe}
                          rim={pinRim}
                          theme={theme}
                        />
                      }
                    >
                      {isBn ? 'একই স্থানের দল / ধরন-হাব' : 'Co-located stack / hub'}
                    </KeyRow>
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-[var(--hud-border)] pt-2">
                    {ALERT_CATEGORIES.map((category) => {
                      const meta = ALERT_CATEGORY_STYLE[category];
                      return (
                        <KeyRow
                          key={category}
                          icon={
                            <span
                              className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] text-white shadow-xs"
                              style={{
                                backgroundColor: alertCategorySwatchBg,
                                border: `1.5px solid ${pinRim}`,
                              }}
                            >
                              <SilhouetteSvg silhouette={ALERT_CATEGORY_SILHOUETTES[category]} />
                            </span>
                          }
                        >
                          {isBn ? meta.label_bn : meta.label_en}
                        </KeyRow>
                      );
                    })}
                  </div>
                </>
              ) : (
                SEVERITIES.map((sev) => {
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
                })
              )}
            </div>
          )}

          {/* News key (only in the News lens): Crisis Mode legend when active, else Broadsheet Ink pins */}
          {isNewsOn && isCrisisKeyActive && (
            <div
              data-testid="map-key-crisis"
              className={cn('flex flex-col gap-2', (isAlertsOn || isWeatherOn) && KEY_BLOCK_DIVIDER)}
            >
              <span
                className="font-semibold"
                style={{ color: eventAccentColor }}
              >
                {isCrisisTrending
                  ? isBn
                    ? 'আলোচিত ঘটনা ভিউ'
                    : 'Trending Event View'
                  : isBn
                    ? 'সংকট মানচিত্র ভিউ'
                    : 'Crisis Map View'}
              </span>

              {eventMapView === 'heatmap' ? (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-col gap-1">
                    <div
                      aria-hidden="true"
                      className="h-2.5 w-full rounded-full border border-slate-900/15 dark:border-white/15"
                      style={{
                        background: isCrisisTrending
                          ? theme === 'light'
                            ? 'linear-gradient(90deg, rgba(147,197,253,0.45), #3b82f6, #1e40af, #0f172a)'
                            : 'linear-gradient(90deg, rgba(56,189,248,0.45), #3b82f6, #818cf8, #f8fafc)'
                          : theme === 'light'
                            ? 'linear-gradient(90deg, rgba(253,186,116,0.5), #f97316, #dc2626, #7f1d1d)'
                            : 'linear-gradient(90deg, rgba(249,115,22,0.5), #ef4444, #facc15, #fffbeb)',
                      }}
                    />
                    <div className="flex justify-between text-[10px] font-medium text-[var(--hud-text-muted)]">
                      <span>{isBn ? 'কম' : 'Low'}</span>
                      <span>{isBn ? 'সর্বোচ্চ' : 'Peak'}</span>
                    </div>
                  </div>
                  <KeyRow
                    icon={
                      <span className="inline-flex h-4 w-5 items-center justify-center rounded-full border border-[var(--hud-border)] bg-[var(--hud-solid)] shadow-xs">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: isCrisisTrending ? '#2563eb' : '#ef4444' }}
                        />
                      </span>
                    }
                  >
                    {isBn ? 'গুরুত্বপূর্ণ মাইলফলক কলআউট' : 'Milestone callout'}
                  </KeyRow>
                  <p className="text-[11px] leading-snug text-[var(--hud-text-muted)]">
                    {isBn
                      ? 'জুম করলে এলাকাভিত্তিক পিল স্বয়ংক্রিয়ভাবে দেখা যাবে।'
                      : 'Zoom in to dissolve into locality capsules.'}
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <KeyRow
                    icon={
                      <span className="inline-flex h-4 items-center gap-0.5 rounded-full border border-[var(--hud-border)] bg-[var(--hud-solid)] px-1 shadow-xs">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: isCrisisTrending ? '#2563eb' : '#dc2626' }}
                        />
                        <span className="h-1 w-2 rounded-xs bg-[var(--hud-text-muted)]/70" />
                      </span>
                    }
                  >
                    {isBn ? 'এলাকা পিল (আপডেট ও বৃদ্ধি)' : 'Cluster pill (count & surge)'}
                  </KeyRow>
                  <KeyRow
                    icon={
                      <span
                        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold text-white"
                        style={{
                          backgroundColor: isCrisisTrending ? '#2563eb' : '#dc2626',
                          border: `1.5px solid ${pinRim}`,
                        }}
                      >
                        {formatNumber(4, language)}
                      </span>
                    }
                  >
                    {isBn ? 'ছোট গুচ্ছ / একক আপডেট' : 'Quiet badge / single pip'}
                  </KeyRow>
                  <KeyRow
                    icon={
                      <span className="relative inline-flex h-3.5 w-3.5 items-center justify-center">
                        <span className="h-3.5 w-3.5 rounded-full border border-amber-400 bg-amber-400/25" />
                        <span className="absolute h-2 w-2 rounded-full bg-amber-400" />
                      </span>
                    }
                  >
                    {isBn ? 'সর্বশেষ / নির্বাচিত ধাপ' : 'Latest / selected step'}
                  </KeyRow>
                  <KeyRow
                    icon={
                      <svg viewBox="0 0 24 12" width="22" height="12" aria-hidden="true">
                        <path
                          d="M2 10 Q12 1 22 6"
                          fill="none"
                          stroke={isCrisisTrending ? '#0284c7' : '#ea580c'}
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                        <circle cx="20" cy="5.2" r="2" fill="#fbbf24" />
                      </svg>
                    }
                  >
                    {isBn ? 'বিস্তারের ধারা (কমেট প্রবাহ)' : 'Spread corridor (comet flow)'}
                  </KeyRow>
                  <div className="flex flex-col gap-1 border-t border-[var(--hud-border)] pt-2">
                    <div className="flex gap-0.5" aria-hidden="true">
                      {(isCrisisTrending
                        ? theme === 'light'
                          ? ['#dbeafe', '#93c5fd', '#60a5fa', '#2563eb', '#1e3a8a']
                          : ['#172554', '#1e3a8a', '#1d4ed8', '#2563eb', '#3b82f6']
                        : theme === 'light'
                          ? ['#fee2e2', '#fca5a5', '#f87171', '#dc2626', '#7f1d1d']
                          : ['#2a0f18', '#5c141d', '#8c1a20', '#b91c1c', '#dc2626']
                      ).map((color) => (
                        <span
                          key={color}
                          className="h-2 flex-1 rounded-[2px]"
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </div>
                    <div className="flex justify-between text-[10px] font-medium text-[var(--hud-text-muted)]">
                      <span>{isBn ? 'কম' : 'Low'}</span>
                      <span>{isBn ? 'মূল কেন্দ্র' : 'Epicenter'}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Classic Event Story Mode key (small events with numbered step trail) */}
          {isNewsOn && activeDevelopingEventId !== null && !isCrisisKeyActive && (
            <div
              data-testid="map-key-event-classic"
              className={cn('flex flex-col gap-1.5', (isAlertsOn || isWeatherOn) && KEY_BLOCK_DIVIDER)}
            >
              <span
                className="font-semibold"
                style={{ color: eventAccentColor }}
              >
                {isCrisisTrending
                  ? isBn
                    ? 'আলোচিত ঘটনা টাইমলাইন'
                    : 'Trending Event Timeline'
                  : isBn
                    ? 'চলমান ঘটনা টাইমলাইন'
                    : 'Event Story Timeline'}
              </span>
              <KeyRow
                icon={
                  <span
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold text-white"
                    style={{
                      backgroundColor: isCrisisTrending ? '#2563eb' : '#dc2626',
                      border: `1.5px solid ${pinRim}`,
                    }}
                  >
                    {formatNumber(1, language)}
                  </span>
                }
              >
                {isBn ? 'ধারাবাহিক ঘটনার ধাপ' : 'Numbered event step'}
              </KeyRow>
              <KeyRow
                icon={
                  <svg viewBox="0 0 24 12" width="22" height="12" aria-hidden="true">
                    <line
                      x1="2"
                      y1="6"
                      x2="22"
                      y2="6"
                      stroke={isCrisisTrending ? '#2563eb' : '#dc2626'}
                      strokeWidth="2"
                      strokeDasharray="3 3"
                      strokeLinecap="round"
                    />
                  </svg>
                }
              >
                {isBn ? 'ঘটনার গতিপথ' : 'Event trajectory'}
              </KeyRow>
              <KeyRow
                icon={
                  <span
                    className="inline-block h-3.5 w-3.5 rounded-[3px]"
                    style={{
                      backgroundColor: isCrisisTrending
                        ? 'rgba(37,99,235,0.28)'
                        : 'rgba(220,38,38,0.28)',
                      border: `1.5px solid ${isCrisisTrending ? '#2563eb' : '#dc2626'}`,
                    }}
                  />
                }
              >
                {isBn ? 'প্রভাবিত জেলা' : 'Affected district'}
              </KeyRow>
            </div>
          )}

          {/* News key (only in the News lens): Broadsheet Ink pin anatomy + 9 category icons */}
          {isNewsOn && activeDevelopingEventId === null && (
            <div
              data-testid="map-key-news"
              className={cn('flex flex-col gap-2', (isAlertsOn || isWeatherOn) && KEY_BLOCK_DIVIDER)}
            >
              {showBlockHeading && (
                <span className="font-semibold" style={{ color: 'var(--lens-news)' }}>
                  {t('lens.news', language)}
                </span>
              )}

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
                    <span className="relative inline-flex h-5 w-5 items-center justify-center">
                      <span
                        className="inline-block h-3.5 w-3.5 rounded-[4px] shadow-xs"
                        style={{
                          backgroundColor: pinFills.politics,
                          border: `1.5px solid ${newsPalette.rim}`,
                        }}
                      />
                      <span
                        className="absolute -top-0.5 -right-0.5 inline-flex h-3 min-w-3 items-center justify-center rounded-full px-0.5 text-[8px] leading-none font-bold tabular-nums"
                        style={{
                          backgroundColor: theme === 'dark' ? '#f4f1ea' : '#172026',
                          color: theme === 'dark' ? '#172026' : '#ffffff',
                          border: `1px solid ${theme === 'dark' ? '#161e27' : '#ffffff'}`,
                        }}
                      >
                        {formatNumber(3, language)}
                      </span>
                    </span>
                  }
                >
                  {t('news.key.orbitBeat', language)}
                </KeyRow>
                <KeyRow
                  icon={
                    <StreetStackBadge
                      fill={pinFills.politics}
                      rim={newsPalette.rim}
                      theme={theme}
                    />
                  }
                >
                  {isBn ? 'একই স্থানের দল / ধরন-হাব' : 'Co-located stack / hub'}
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

          {/* Food key (only when Food lens is active): Direction 3 pins + 9 category silhouettes */}
          {isFoodOn && (
            <div
              data-testid="map-key-food"
              className={cn('flex flex-col gap-2', (isAlertsOn || isWeatherOn) && KEY_BLOCK_DIVIDER)}
            >
              {showBlockHeading && (
                <span className="font-semibold" style={{ color: 'var(--lens-food)' }}>
                  {t('lens.food', language)}
                </span>
              )}

              <div className="flex flex-col gap-1.5">
                <KeyRow
                  icon={<Direction3TeardropIcon fill={foodFills.restaurant} rim={pinRim} />}
                >
                  {t('food.key.pin', language)}
                </KeyRow>
                <KeyRow
                  icon={<FrostedClusterBadge count={formatNumber(12, language)} theme={theme} />}
                >
                  {t('food.key.cluster', language)}
                </KeyRow>
                <KeyRow icon={<VideoPipBadge theme={theme} />}>
                  {t('food.key.videoBadge', language)}
                </KeyRow>
                <KeyRow
                  icon={
                    <StreetStackBadge
                      fill={foodFills.street_food}
                      rim={pinRim}
                      theme={theme}
                    />
                  }
                >
                  {isBn ? 'একই স্থানের দল / ধরন-হাব' : 'Co-located stack / hub'}
                </KeyRow>
              </div>

              {/* 9 Direction 3 category swatches & silhouettes */}
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-[var(--hud-border)] pt-2">
                {FOOD_CATEGORIES.map((category) => {
                  const meta = SUGGESTED_CATEGORY_STYLE[category];
                  return (
                    <KeyRow
                      key={category}
                      icon={
                        <span
                          className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] text-white shadow-xs"
                          style={{
                            backgroundColor: foodFills[category],
                            border: `1.5px solid ${pinRim}`,
                          }}
                        >
                          <SilhouetteSvg silhouette={FOOD_CATEGORY_SILHOUETTES[category]} />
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

          {/* Travel key (only when Travel lens is active): Direction 3 pins + 10 category silhouettes */}
          {isTravelOn && (
            <div
              data-testid="map-key-travel"
              className={cn('flex flex-col gap-2', (isAlertsOn || isWeatherOn || isFoodOn) && KEY_BLOCK_DIVIDER)}
            >
              {showBlockHeading && (
                <span className="font-semibold" style={{ color: 'var(--lens-travel)' }}>
                  {t('lens.travel', language)}
                </span>
              )}

              <div className="flex flex-col gap-1.5">
                <KeyRow
                  icon={<Direction3TeardropIcon fill={travelFills.beach_coast} rim={pinRim} />}
                >
                  {t('travel.key.pin', language)}
                </KeyRow>
                <KeyRow
                  icon={<FrostedClusterBadge count={formatNumber(12, language)} theme={theme} />}
                >
                  {t('travel.key.cluster', language)}
                </KeyRow>
                <KeyRow icon={<VideoPipBadge theme={theme} />}>
                  {t('travel.key.videoBadge', language)}
                </KeyRow>
                <KeyRow
                  icon={
                    <StreetStackBadge
                      fill={travelFills.hill_nature}
                      rim={pinRim}
                      theme={theme}
                    />
                  }
                >
                  {isBn ? 'একই স্থানের দল / ধরন-হাব' : 'Co-located stack / hub'}
                </KeyRow>
                {travelShowNewsAlerts && (
                  <KeyRow icon={travelAlertMiniPin}>
                    {t('travel.key.newsAlert', language)}
                  </KeyRow>
                )}
              </div>

              {/* 10 Direction 3 category swatches & silhouettes */}
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-[var(--hud-border)] pt-2">
                {TRAVEL_CATEGORIES.map((category) => {
                  const meta = TRAVEL_CATEGORY_LABELS[category];
                  return (
                    <KeyRow
                      key={category}
                      icon={
                        <span
                          className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] text-white shadow-xs"
                          style={{
                            backgroundColor: travelFills[category],
                            border: `1.5px solid ${pinRim}`,
                          }}
                        >
                          <SilhouetteSvg silhouette={TRAVEL_CATEGORY_SILHOUETTES[category]} />
                        </span>
                      }
                    >
                      {isBn ? meta.bn : meta.en}
                    </KeyRow>
                  );
                })}
              </div>
            </div>
          )}

    </>
  );

  const creditsContent = hasCredits ? (
    <>
      {isWeatherOn && <p>{t('weather.credits', language)}</p>}
      {isFoodOn && <p>{foodPinsStatus.attributionText || t('food.key.credits', language)}</p>}
      {isTravelOn && (
        <p>{travelPinsStatus.attributionText || t('travel.key.credits', language)}</p>
      )}
    </>
  ) : null;

  if (variant === 'drawer') {
    if (!isOpen) {
      return (
        <section data-testid="map-legend" aria-label={t('hud.legend', language)}>
          <button
            type="button"
            data-testid="map-key-toggle"
            aria-expanded={false}
            aria-controls={isOpen ? 'map-key-content' : undefined}
            aria-label={`${t('hud.expandLegend', language)} (${pill})`}
            onClick={() => setOpen(true)}
            className={cn(
              'flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-hud-container)] border border-[var(--hud-border)] bg-[var(--hud-bg)] px-3 text-sm font-medium text-[var(--hud-text)] shadow-[var(--hud-shadow)] backdrop-blur-[var(--hud-blur)]',
              'transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 dark:hover:bg-white/10',
              'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--map-brand)]'
            )}
          >
            <MapGlyph size={16} aria-hidden="true" className="shrink-0 text-[var(--hud-text-muted)]" />
            <span className="truncate">{t('hud.legend', language)}</span>
            <span className="shrink-0 rounded-full bg-slate-900/8 px-2 py-0.5 text-xs font-semibold text-[var(--hud-text-muted)] tabular-nums dark:bg-white/10">
              {pill}
            </span>
            <ChevronUp size={16} aria-hidden="true" className="shrink-0 text-[var(--hud-text-muted)]" />
          </button>
        </section>
      );
    }

    return (
      <section
        data-testid="map-legend"
        aria-labelledby="map-key-title"
        className="flex min-h-0 max-h-full w-[240px] flex-col overflow-hidden rounded-[var(--radius-hud-container)] border border-[var(--hud-border)] bg-[var(--hud-bg)] text-[var(--hud-text)] shadow-[var(--hud-shadow)] backdrop-blur-[var(--hud-blur)]"
        style={maxHeightPx ? { maxHeight: `${maxHeightPx}px` } : undefined}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--hud-border)] py-1.5 pr-1.5 pl-3">
          <MapGlyph size={16} aria-hidden="true" className="shrink-0 text-[var(--hud-text-muted)]" />
          <h3 id="map-key-title" className="m-0 min-w-0 flex-1 truncate text-sm font-semibold text-[var(--hud-text)]">
            {t('hud.legend', language)}
          </h3>
          <span className="shrink-0 rounded-full bg-slate-900/8 px-2 py-0.5 text-xs font-semibold text-[var(--hud-text-muted)] tabular-nums dark:bg-white/10">
            {pill}
          </span>
          <button
            type="button"
            data-testid="map-key-toggle"
            aria-expanded={true}
            aria-controls="map-key-content"
            aria-label={t('hud.foldLegend', language)}
            onClick={() => setOpen(false)}
            className={cn(
              'inline-flex h-11 w-11 lg:h-9 lg:w-9 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-hud-control)] text-[var(--hud-text-muted)]',
              'transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 hover:text-[var(--hud-text)] dark:hover:bg-white/10',
              'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--map-brand)]'
            )}
          >
            <ChevronDown size={16} aria-hidden="true" />
          </button>
        </div>

        <div
          id="map-key-content"
          data-testid="map-key-content"
          className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain px-3 py-2 text-xs text-[var(--hud-text)]"
        >
          {keyBlocks}
        </div>

        {creditsContent && (
          <div className="flex shrink-0 flex-col gap-1 border-t border-[var(--hud-border)] px-3 py-2 text-[11px] leading-snug text-[var(--hud-text-muted)]">
            {creditsContent}
          </div>
        )}
      </section>
    );
  }

  return (
    <section data-testid="map-legend" aria-labelledby="map-key-title" className="flex flex-col">
      <h3 id="map-key-title" className="m-0">
        <button
          type="button"
          data-testid="map-key-toggle"
          aria-expanded={isOpen}
          aria-controls={isOpen ? 'map-key-content' : undefined}
          onClick={() => setOpen(!isOpen)}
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
              isOpen && 'rotate-180'
            )}
          />
        </button>
      </h3>

      {isOpen && (
        <div
          id="map-key-content"
          data-testid="map-key-content"
          className="custom-scrollbar flex max-h-[min(46dvh,22rem)] flex-col gap-3 overflow-y-auto overscroll-contain px-1 pt-2 pb-1 text-xs text-[var(--hud-text)]"
        >
          {keyBlocks}

          {/* Data credits footer */}
          {creditsContent && (
            <div className="flex flex-col gap-1 border-t border-[var(--hud-border)] pt-2 text-[11px] leading-snug text-[var(--hud-text-muted)]">
              {creditsContent}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
