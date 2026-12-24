'use client';

import React from 'react';
import { CloudRain, RefreshCw, Thermometer, X } from 'lucide-react';
import { getDataStatus } from '@/config/dataStatus';
import { t } from '@/i18n/map';
import { isWeatherForecastUnavailable, type WeatherUiMetric } from '@/lib/weatherUi';
import { useMapStore } from '@/store/useMapStore';
import { Chip, HudSurface, ScrollRail } from '@/components/hud/primitives';

const METRIC_OPTIONS: ReadonlyArray<{
  id: WeatherUiMetric;
  icon: React.ElementType;
  labelKey: 'weather.metric.rain' | 'weather.metric.temp';
  testId: string;
}> = [
  {
    id: 'rain',
    icon: CloudRain,
    labelKey: 'weather.metric.rain',
    testId: 'weather-metric-rain',
  },
  {
    id: 'temp',
    icon: Thermometer,
    labelKey: 'weather.metric.temp',
    testId: 'weather-metric-temp',
  },
];

/**
 * Bengal Editorial Weather filter strip with 2-option metric switcher:
 * Rain (বৃষ্টিপাত) and Feels Like (অনুভূত তাপমাত্রা).
 * Uses solid paper/ink surfaces and crisp 1px borders (zero glassmorphism, zero glow).
 */
export default function WeatherFilterStripV2() {
  const weatherOn = useMapStore((s) => Boolean(s.overlays.weather));
  const weatherMetric = useMapStore((s) => s.weatherMetric);
  const weatherStatus = useMapStore((s) => s.weatherStatus);
  const weatherOverlay = useMapStore((s) => s.weatherOverlay);
  const retryWeather = useMapStore((s) => s.retryWeather);
  const language = useMapStore((s) => s.language);
  const setWeatherMetric = useMapStore((s) => s.setWeatherMetric);
  const setOverlay = useMapStore((s) => s.setOverlay);

  const weatherDataStatus = getDataStatus('weather');
  if (!weatherOn || weatherDataStatus === 'hidden') {
    return null;
  }

  const unavailable = isWeatherForecastUnavailable(weatherOverlay, weatherStatus);

  return (
    <div
      data-testid="weather-filter-bar"
      className="relative flex w-full min-w-0 flex-col"
    >
      <HudSurface
        className="relative flex min-h-[44px] w-fit max-w-full min-w-0 items-center gap-1.5 px-2.5 py-0 max-md:w-full md:min-h-10"
        style={{ borderRadius: 'var(--radius-hud-control)' }}
      >
        <ScrollRail className="-my-px min-w-0 gap-1.5 py-1 max-md:flex-1 md:py-0.5">
          {/* Weather header + quick close */}
          <div
            className="flex shrink-0 items-center gap-1.5 border-r pr-2.5 text-sm font-semibold"
            style={{ borderColor: 'var(--hud-border)', color: 'var(--map-brand)' }}
          >
            <CloudRain size={15} aria-hidden="true" />
            <span>{t('lens.weather', language)}</span>
            <button
              type="button"
              data-testid="weather-overlay-close"
              onClick={() => setOverlay('weather', false)}
              aria-label={t('weather.turnOff', language)}
              title={t('weather.turnOff', language)}
              className="relative ml-0.5 inline-flex h-6 w-6 items-center justify-center rounded-md cursor-pointer text-[var(--hud-text-muted)] transition-colors duration-150 before:absolute before:-inset-[10px] before:content-[''] hover:bg-slate-900/10 hover:text-[var(--hud-text)] focus-visible:outline-2 focus-visible:outline-[var(--map-brand)] dark:hover:bg-white/10"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>

          {/* 2-option metric switcher: Rain vs Feels Like */}
          <div
            role="radiogroup"
            aria-label={t('weather.metricGroupLabel', language)}
            className="flex shrink-0 items-center gap-1.5"
          >
            {METRIC_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = weatherMetric === opt.id;
              return (
                <Chip
                  key={opt.id}
                  role="radio"
                  aria-checked={active}
                  data-testid={opt.testId}
                  onClick={() => setWeatherMetric(opt.id)}
                  className={
                    active
                      ? 'border-[var(--map-brand)] bg-[var(--map-brand)] text-white hover:bg-[var(--map-brand)] dark:text-slate-950 dark:hover:bg-[var(--map-brand)]'
                      : undefined
                  }
                >
                  <Icon size={14} aria-hidden="true" />
                  <span>{t(opt.labelKey, language)}</span>
                </Chip>
              );
            })}
          </div>
        </ScrollRail>

        {/* Offline Demo badge, only when the fallback mock is active */}
        {weatherStatus.source === 'mock' && !weatherStatus.loading && (
          <span
            data-testid="weather-offline-badge"
            className="hidden shrink-0 items-center rounded border border-amber-500/50 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800 sm:inline-flex dark:border-amber-500/40 dark:bg-amber-950/70 dark:text-amber-300"
          >
            {t('weather.offlineDemo', language)}
          </span>
        )}
      </HudSurface>

      {unavailable && (
        <HudSurface
          role="status"
          data-testid="weather-unavailable-status"
          className="mt-1.5 flex w-fit max-w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 text-xs"
          style={{ borderRadius: 'var(--radius-hud-control)' }}
        >
          <span className="font-semibold text-[var(--hud-text)]">
            {t('weather.forecastUnavailable', language)}
          </span>
          <span className="text-[var(--hud-text-muted)]">{t('weather.bmdReference', language)}</span>
          <button
            type="button"
            data-testid="weather-unavailable-retry"
            onClick={retryWeather}
            className="inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 font-semibold text-[var(--map-brand)] hover:bg-slate-900/5 focus-visible:outline-2 focus-visible:outline-[var(--map-brand)] dark:hover:bg-white/10"
          >
            <RefreshCw size={13} aria-hidden="true" />
            <span>{t('weather.retry', language)}</span>
          </button>
        </HudSurface>
      )}
    </div>
  );
}
