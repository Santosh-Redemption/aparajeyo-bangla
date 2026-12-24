'use client';

import React, { useState } from 'react';
import { formatBstTimestamp, formatWeatherNumber } from '@/features/weather';
import { getDataStatus } from '@/config/dataStatus';
import { t } from '@/i18n/map';
import {
  formatBstHourLabel,
  isDryRainOutlook,
  isWeatherForecastUnavailable,
  resolveWeatherSlotIndex,
  slotIndexToBstHour,
} from '@/lib/weatherUi';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import type { Language } from '@/types';
import { BstTimeBar } from './BstTimeBar';

export interface WeatherTimeBarProps {
  isMobile?: boolean;
  onMobileOpenChange?: (open: boolean) => void;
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
 * 24-hour BST Weather Time-Bar built on `BstTimeBar`.
 * Scrubs all 64 district polygons strictly in memory via `useWeatherSync` -> `map.setFeatureState()`
 * with zero extra network calls.
 */
export function WeatherTimeBar({
  isMobile = false,
  onMobileOpenChange,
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

  const [fallbackStart] = useState(() => formatBstTimestamp(Date.now()));

  if (!weatherOn || getDataStatus('weather') === 'hidden') {
    return null;
  }

  const isBn = language === 'bn';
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
  const offsetStr = formatWeatherNumber(slotIndex, language, 0);
  const offsetLabel = isBn ? `+${offsetStr} ঘণ্টা` : `+${offsetStr}h`;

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

  const timeBar = (
    <BstTimeBar
      testId="weather-time-bar"
      topSlot={dryNotice}
      isMobile={isMobile}
      maxWidthClass="max-w-[320px]"
      showReadoutWhenDefault={false}
      anyRightDrawerOpen={anyRightDrawerOpen}
      openLabel={t('time.openScrubber', language)}
      hideLabel={t('time.hideScrubber', language)}
      mobileCollapsedLabel={!isNow ? offsetLabel : null}
      onMobileOpenChange={onMobileOpenChange}
      mobileMetaSlot={
        !isNow ? (
          <span
            data-testid="weather-time-offset"
            className="px-0.5 text-center text-[10px] leading-tight font-semibold text-[var(--map-brand)] tabular-nums"
          >
            {offsetLabel}
          </span>
        ) : undefined
      }
      leftSlot={
        !isNow ? (
          <span
            data-testid="weather-time-offset"
            className="inline-flex h-9 shrink-0 items-center px-2 text-[13px] font-semibold text-[var(--map-brand)] tabular-nums"
          >
            {offsetLabel}
          </span>
        ) : undefined
      }
      resetLabel={t('weather.now', language)}
      resetTestId="weather-time-now"
      isDefaultMode={isNow}
      onToggleDefaultMode={() => setWeatherHour(null)}
      min={0}
      max={23}
      step={1}
      value={slotIndex}
      onChange={handleSlotChange}
      sliderAriaLabel={t('weather.timeScrubberAria', language)}
      sliderTestId="weather-time-slider"
      readoutText={formatBstHourLabel(activeBstHour, language)}
      readoutTestId="weather-time-readout"
      readoutHighlighted={!isNow}
      // Phones have no filter strip to say this; never pass the raw load error through.
      errorText={
        isMobile && isWeatherForecastUnavailable(weatherOverlay, weatherStatus)
          ? t('weather.forecastUnavailable', language)
          : null
      }
    />
  );

  // Phones collapse the bar into a pill, so the notice sits above the dock, left of Ora
  if (!isMobile || !dryNotice || anyRightDrawerOpen) return timeBar;

  return (
    <>
      <div
        className="pointer-events-auto fixed z-30 max-w-[320px] rounded-[var(--radius-hud-container)] border border-[var(--hud-border)] bg-[var(--hud-bg)] py-0.5 shadow-[var(--hud-shadow)] backdrop-blur-[var(--hud-blur)]"
        style={{
          left: 'max(12px, env(safe-area-inset-left, 0px))',
          right: 'max(84px, env(safe-area-inset-right, 0px))',
          bottom: 'calc(var(--hud-dock-top) + 8px)',
        }}
      >
        {dryNotice}
      </div>
      {timeBar}
    </>
  );
}
