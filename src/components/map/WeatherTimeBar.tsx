'use client';

import React, { useState } from 'react';
import { CloudRain, Thermometer } from 'lucide-react';
import { formatBstTimestamp, formatWeatherNumber } from '@/features/weather';
import { getDataStatus } from '@/config/dataStatus';
import { t } from '@/i18n/map';
import {
  formatBstHourLabel,
  resolveWeatherSlotIndex,
  slotIndexToBstHour,
} from '@/lib/weatherUi';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import { BstTimeBar } from './BstTimeBar';

/**
 * 24-hour BST Weather Time-Bar built on `BstTimeBar`.
 * Scrubs all 64 district polygons strictly in memory via `useWeatherSync` -> `map.setFeatureState()`
 * with zero extra network calls.
 */
export function WeatherTimeBar() {
  const weatherOn = useMapStore((s) => Boolean(s.overlays.weather));
  const weatherMetric = useMapStore((s) => s.weatherMetric);
  const weatherHour = useMapStore((s) => s.weatherHour);
  const weatherOverlay = useMapStore((s) => s.weatherOverlay);
  const weatherStatus = useMapStore((s) => s.weatherStatus);
  const panelOpen = useMapStore((s) => s.panel.open);
  const panelMinimized = useMapStore((s) => Boolean(s.panel.minimized));
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const selectedNewsPinId = useMapStore((s) => s.selectedNewsPinId);
  const selectedAlertId = useMapStore((s) => s.selectedAlertId);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const setWeatherHour = useMapStore((s) => s.setWeatherHour);

  const [fallbackStart] = useState(() => formatBstTimestamp(Date.now()));

  if (!weatherOn || getDataStatus('weather') === 'hidden') {
    return null;
  }

  const isDark = theme === 'dark';
  const isBn = language === 'bn';
  const anyRightDrawerOpen =
    (panelOpen && !panelMinimized) ||
    selectedFoodPinId !== null ||
    selectedNewsPinId !== null ||
    selectedAlertId !== null;

  const windowStart = weatherOverlay?.window_start ?? fallbackStart;
  const slotIndex = resolveWeatherSlotIndex(windowStart, weatherHour);
  const activeBstHour = slotIndexToBstHour(windowStart, slotIndex);
  const isNow = weatherHour === null || slotIndex === 0;
  const offsetStr = formatWeatherNumber(slotIndex, language, 0);
  const MetricIcon = weatherMetric === 'temp' ? Thermometer : CloudRain;

  const handleSlotChange = (nextSlot: number) => {
    if (nextSlot <= 0) {
      setWeatherHour(null);
      return;
    }
    setWeatherHour(slotIndexToBstHour(windowStart, nextSlot));
  };

  return (
    <BstTimeBar
      testId="weather-time-bar"
      variant="editorial"
      anyRightDrawerOpen={anyRightDrawerOpen}
      isDark={isDark}
      leftSlot={
        <div
          className={cn(
            'flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold',
            isDark
              ? 'border-slate-800 bg-slate-900 text-slate-200'
              : 'border-slate-200 bg-slate-50 text-slate-800'
          )}
        >
          <MetricIcon size={12} className="shrink-0 text-[var(--map-brand)]" aria-hidden="true" />
          <span className="hidden sm:inline">
            {t(
              weatherMetric === 'temp' ? 'weather.metric.temp' : 'weather.metric.rain',
              language
            )}
          </span>
          <span aria-hidden="true" className="hidden sm:inline text-slate-400">
            ·
          </span>
          <span data-testid="weather-time-offset" className="font-mono tabular-nums">
            {isBn ? `+${offsetStr} ঘণ্টা` : `+${offsetStr}h`}
          </span>
        </div>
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
      errorText={weatherStatus.error}
    />
  );
}
