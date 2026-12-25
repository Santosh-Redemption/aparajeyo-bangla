'use client';

import React, { useState } from 'react';
import { formatBstTimestamp } from '@/features/weather';
import { getDataStatus } from '@/config/dataStatus';
import { t } from '@/i18n/map';
import {
  formatWeatherOffsetLabel,
  isDryRainOutlook,
  isOutsideDhakaTime,
  isWeatherForecastUnavailable,
  resolveWeatherSlotIndex,
  slotIndexToBstHour,
  type WeatherUiMetric,
} from '@/lib/weatherUi';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import type { Language, Theme } from '@/types';
import { SegmentedControl } from '@/components/hud/primitives';
import { BstTimeBar } from './BstTimeBar';
import { WEATHER_RAIN_SCALE, WEATHER_TEMP_SCALE } from './layers/weather';

export interface WeatherTimeBarProps {
  isMobile?: boolean;
  onMobileOpenChange?: (open: boolean) => void;
  desktopOpen?: boolean;
  onDesktopOpenChange?: (open: boolean) => void;
}

/** Says why a dry rain map looks plain, and offers the temperature map. */
export function DryDayNotice({
  language,
  onSeeTemperature,
  className,
}: {
  language: Language;
  onSeeTemperature: () => void;
  className?: string;
}) {
  return (
    <div
      data-testid="weather-dry-notice"
      className={cn('flex items-center justify-between gap-2', className)}
    >
      <p
        role="status"
        className={cn(
          'min-w-0 text-xs font-medium text-[var(--hud-text)]',
          language === 'bn' && 'leading-[1.6]'
        )}
      >
        {t('weather.dryNotice', language)}
      </p>
      <button
        type="button"
        data-testid="weather-dry-see-temp"
        onClick={onSeeTemperature}
        className="inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-[var(--radius-hud-control)] px-2 text-xs font-semibold text-[var(--map-brand)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--map-brand)] md:min-h-9"
      >
        {t('weather.seeTemperature', language)}
      </button>
    </div>
  );
}

/**
 * What the district colours mean, and which hour they show. The rain key leaves out the 0.2 mm
 * "any rain at all" stop, so five steps fit a phone.
 */
export function WeatherColorKey({
  language,
  metric,
  theme,
  timeLabel,
  className,
}: {
  language: Language;
  metric: WeatherUiMetric;
  theme: Theme;
  timeLabel: string | null;
  className?: string;
}) {
  const stops =
    metric === 'temp'
      ? WEATHER_TEMP_SCALE[theme]
      : WEATHER_RAIN_SCALE[theme].filter((stop) => stop.value !== 0.2);

  return (
    <div
      data-testid="weather-color-key"
      className={cn('text-[11px] leading-tight text-[var(--hud-text-muted)]', className)}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span>{t(metric === 'temp' ? 'weather.keyTemp' : 'weather.keyRain', language)}</span>
        {timeLabel && (
          <span
            data-testid="weather-time-offset"
            className="ml-auto text-xs font-semibold text-[var(--map-brand)] tabular-nums"
          >
            {timeLabel}
          </span>
        )}
      </div>
      <ul className="mt-1 flex gap-0.5">
        {stops.map((stop) => (
          <li key={stop.value} className="min-w-0 flex-1 text-center tabular-nums">
            <span
              aria-hidden="true"
              className="block h-1.5 rounded-full ring-1 ring-slate-900/15 ring-inset dark:ring-white/20"
              style={{ backgroundColor: stop.color }}
            />
            {(language === 'bn' ? stop.labelBn : stop.labelEn).replace(/ ?(mm|মিমি|°C|°সে)/, '')}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * 24-hour BST Weather Time-Bar built on `BstTimeBar`.
 * Scrubs all 64 district polygons strictly in memory via `useWeatherSync` -> `map.setFeatureState()`
 * with zero extra network calls.
 */
export function WeatherTimeBar({
  isMobile = false,
  onMobileOpenChange,
  desktopOpen,
  onDesktopOpenChange,
}: WeatherTimeBarProps) {
  const weatherOn = useMapStore((s) => Boolean(s.overlays.weather));
  const weatherHour = useMapStore((s) => s.weatherHour);
  const weatherOverlay = useMapStore((s) => s.weatherOverlay);
  const weatherStatus = useMapStore((s) => s.weatherStatus);
  const panelOpen = useMapStore((s) => s.panel.open);
  const panelMinimized = useMapStore((s) => Boolean(s.panel.minimized));
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const selectedTravelPinId = useMapStore((s) => s.selectedTravelPinId);
  const selectedNewsPinId = useMapStore((s) => s.selectedNewsPinId);
  const selectedAlertId = useMapStore((s) => s.selectedAlertId);
  const language = useMapStore((s) => s.language);
  const setWeatherHour = useMapStore((s) => s.setWeatherHour);
  const weatherMetric = useMapStore((s) => s.weatherMetric);
  const setWeatherMetric = useMapStore((s) => s.setWeatherMetric);
  const theme = useMapStore((s) => s.theme);

  const [fallbackStart] = useState(() => formatBstTimestamp(Date.now()));

  if (!weatherOn || getDataStatus('weather') === 'hidden') {
    return null;
  }

  const anyRightDrawerOpen =
    (panelOpen && !panelMinimized) ||
    selectedFoodPinId !== null ||
    selectedTravelPinId !== null ||
    selectedNewsPinId !== null ||
    selectedAlertId !== null;

  const windowStart = weatherOverlay?.window_start ?? fallbackStart;
  const slotIndex = resolveWeatherSlotIndex(windowStart, weatherHour);
  const activeBstHour = slotIndexToBstHour(windowStart, slotIndex);
  const isNow = weatherHour === null || slotIndex === 0;
  const timeLabel = formatWeatherOffsetLabel(isNow ? 0 : slotIndex, activeBstHour, language);
  // Only a clock hour needs a zone
  const zonedTimeLabel =
    !isNow && isOutsideDhakaTime() ? `${timeLabel} · ${t('time.dhaka', language)}` : timeLabel;
  const unavailable = isWeatherForecastUnavailable(weatherOverlay, weatherStatus);

  const handleSlotChange = (nextSlot: number) => {
    if (nextSlot <= 0) {
      setWeatherHour(null);
      return;
    }
    setWeatherHour(slotIndexToBstHour(windowStart, nextSlot));
  };

  const dryNotice =
    weatherMetric === 'rain' && isDryRainOutlook(weatherOverlay) ? (
      <DryDayNotice
        language={language}
        onSeeTemperature={() => setWeatherMetric('temp')}
        className="px-2"
      />
    ) : null;

  // On mobile, BstTimeBar collapses into a horizontal pill above the dock and renders
  // `topSlot` (dry notice + color key) only while expanded.
  const colorKey = unavailable ? null : (
    <WeatherColorKey
      language={language}
      metric={weatherMetric}
      theme={theme}
      // A desktop bar already says "Now" on its pressed button
      timeLabel={isMobile || !isNow ? zonedTimeLabel : null}
      className="px-2 py-1"
    />
  );

  const miniScaleStops =
    weatherMetric === 'temp'
      ? WEATHER_TEMP_SCALE[theme]
      : WEATHER_RAIN_SCALE[theme].filter((stop) => stop.value !== 0.2);

  const mobileMetricSwitcher = isMobile ? (
    <div className="px-2 pt-1">
      <SegmentedControl<WeatherUiMetric>
        data-testid="weather-metric-mobile"
        aria-label={t('weather.metricGroupLabel', language)}
        options={[
          {
            value: 'rain',
            label: t('weather.metric.rain', language),
            testId: 'weather-metric-rain',
          },
          {
            value: 'temp',
            label: t('weather.metric.temp', language),
            testId: 'weather-metric-temp',
          },
        ]}
        value={weatherMetric}
        onChange={setWeatherMetric}
        fullWidth
        className="shadow-none"
      />
    </div>
  ) : null;

  return (
    <BstTimeBar
      testId="weather-time-bar"
      topSlot={
        mobileMetricSwitcher || dryNotice || colorKey ? (
          <>
            {mobileMetricSwitcher}
            {dryNotice}
            {colorKey}
          </>
        ) : undefined
      }
      isMobile={isMobile}
      maxWidthClass="max-w-[356px]"
      hideReadout
      anyRightDrawerOpen={anyRightDrawerOpen}
      openLabel={`${t('time.openScrubber', language)}, ${zonedTimeLabel}`}
      hideLabel={t('time.hideScrubber', language)}
      onMobileOpenChange={onMobileOpenChange}
      desktopOpen={desktopOpen}
      onDesktopOpenChange={onDesktopOpenChange}
      resetLabel={t('weather.now', language)}
      resetTestId="weather-time-now"
      showLiveDot
      liveTone={isNow}
      isDefaultMode={isNow}
      onToggleDefaultMode={() => setWeatherHour(null)}
      min={0}
      max={23}
      step={1}
      value={slotIndex}
      onChange={handleSlotChange}
      sliderAriaLabel={t('weather.timeScrubberAria', language)}
      sliderTestId="weather-time-slider"
      readoutText={zonedTimeLabel}
      mobileCollapsedNotice={
        !unavailable && dryNotice ? (
          <div className="rounded-[var(--radius-hud-container)] border border-[var(--hud-border)] bg-[var(--hud-bg)] py-0.5 shadow-[var(--hud-shadow)] backdrop-blur-[var(--hud-blur)]">
            {dryNotice}
          </div>
        ) : undefined
      }
      mobileCollapsedSummary={
        unavailable ? (
          <span
            data-testid="weather-time-offset"
            className="truncate text-amber-700 dark:text-amber-300"
          >
            {t('weather.forecastUnavailable', language)}
          </span>
        ) : (
          <>
            <span
              data-testid="weather-time-offset"
              className={cn(
                'truncate tabular-nums',
                !isNow ? 'text-[var(--map-brand)]' : 'text-[var(--hud-text-muted)]'
              )}
            >
              {isNow
                ? t(weatherMetric === 'temp' ? 'weather.keyTemp' : 'weather.keyRain', language)
                : zonedTimeLabel}
            </span>
            <span
              aria-hidden="true"
              className="hidden shrink-0 items-center gap-0.5 min-[390px]:flex"
            >
              {miniScaleStops.map((stop) => (
                <span
                  key={stop.value}
                  className="h-2 w-2 rounded-full ring-1 ring-slate-900/15 ring-inset dark:ring-white/20"
                  style={{ backgroundColor: stop.color }}
                />
              ))}
            </span>
          </>
        )
      }
      // Phones have no filter strip to say this; never pass the raw load error through.
      errorText={isMobile && unavailable ? t('weather.forecastUnavailable', language) : null}
    />
  );
}
