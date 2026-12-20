'use client';

import React from 'react';
import { CloudRain, Thermometer, X } from 'lucide-react';
import { toBanglaDigits } from '@/features/weather';
import { getDataStatus } from '@/config/dataStatus';
import { t } from '@/i18n/map';
import type { WeatherUiMetric } from '@/lib/weatherUi';
import { useMapStore } from '@/store/useMapStore';
import { ScrollRail } from '@/components/hud/primitives';
import { cn } from '@/lib/utils';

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

function formatIssuedHhMm(issuedAt: string | null | undefined, isBn: boolean): string | null {
  if (!issuedAt) return null;
  const match = /T(\d{2}:\d{2})/.exec(issuedAt);
  if (!match) return null;
  return isBn ? toBanglaDigits(match[1]) : match[1];
}

/**
 * Bengal Editorial Weather filter strip with 2-option metric switcher:
 * Rain (বৃষ্টিপাত) and Feels Like (অনুভূত তাপমাত্রা).
 * Uses solid paper/ink surfaces and crisp 1px borders (zero glassmorphism, zero glow).
 */
export default function WeatherFilterStripV2() {
  const weatherOn = useMapStore((s) => Boolean(s.overlays.weather));
  const weatherMetric = useMapStore((s) => s.weatherMetric);
  const weatherOverlay = useMapStore((s) => s.weatherOverlay);
  const weatherStatus = useMapStore((s) => s.weatherStatus);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const setWeatherMetric = useMapStore((s) => s.setWeatherMetric);
  const setOverlay = useMapStore((s) => s.setOverlay);

  const weatherDataStatus = getDataStatus('weather');
  if (!weatherOn || weatherDataStatus === 'hidden') {
    return null;
  }

  const isDark = theme === 'dark';
  const isBn = language === 'bn';
  const issuedTime = formatIssuedHhMm(weatherOverlay?.issued_at, isBn);

  return (
    <div
      data-testid="weather-filter-bar"
      className="relative flex w-full min-w-0 flex-col"
    >
      <div
        className={cn(
          'flex min-h-[44px] w-full min-w-0 items-center justify-between gap-2 rounded-[var(--radius-hud-control)] border border-[var(--hud-border)] px-2.5 py-0 shadow-[var(--hud-shadow)]',
          isDark
            ? 'bg-slate-950 text-slate-100'
            : 'bg-white text-slate-900'
        )}
      >
        <ScrollRail className="-my-px min-h-11 min-w-0 flex-1 gap-2 py-1">
          {/* Weather header + quick close */}
          <div
            className={cn(
              'flex shrink-0 items-center gap-1.5 border-r pr-2 text-sm font-semibold',
              isDark ? 'border-slate-800' : 'border-slate-200'
            )}
            style={{ color: 'var(--map-brand)' }}
          >
            <CloudRain size={15} aria-hidden="true" />
            <span>{t('lens.weather', language)}</span>
            <button
              type="button"
              data-testid="weather-overlay-close"
              onClick={() => setOverlay('weather', false)}
              aria-label={t('weather.turnOff', language)}
              title={t('weather.turnOff', language)}
              className={cn(
                'relative ml-0.5 inline-flex h-6 w-6 items-center justify-center rounded-md cursor-pointer transition-colors duration-150 before:absolute before:-inset-[10px] before:content-[\'\'] focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]',
                isDark
                  ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
              )}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>

          {/* 2-pill metric switcher: Rain vs Feels Like */}
          <div
            role="radiogroup"
            aria-label={t('weather.metricGroupLabel', language)}
            className="flex shrink-0 items-center gap-1"
          >
            {METRIC_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = weatherMetric === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid={opt.testId}
                  onClick={() => setWeatherMetric(opt.id)}
                  className={cn(
                    'inline-flex min-h-[34px] items-center gap-1.5 rounded-lg relative before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[\'\'] border px-3 text-xs font-semibold cursor-pointer select-none transition-colors duration-150',
                    'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--map-brand)]',
                    active
                      ? isDark
                        ? 'border-slate-100 bg-slate-100 text-slate-950'
                        : 'border-slate-900 bg-slate-900 text-white'
                      : isDark
                        ? 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:text-slate-950'
                  )}
                >
                  <Icon size={13} aria-hidden="true" />
                  <span>{t(opt.labelKey, language)}</span>
                </button>
              );
            })}
          </div>
        </ScrollRail>

        {/* Right: Offline Demo badge (when fallback mock active) + BST update timestamp */}
        <div className="hidden sm:flex shrink-0 items-center gap-2">
          {weatherStatus.source === 'mock' && !weatherStatus.loading && (
            <span
              data-testid="weather-offline-badge"
              className={cn(
                'inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                isDark
                  ? 'border-amber-500/40 bg-amber-950/70 text-amber-300'
                  : 'border-amber-500/50 bg-amber-50 text-amber-800'
              )}
            >
              {t('weather.offlineDemo', language)}
            </span>
          )}
          {issuedTime && !weatherStatus.loading && (
            <span
              data-testid="weather-issued-time"
              className={cn(
                'inline-flex items-center text-[11px] font-mono tabular-nums',
                isDark ? 'text-slate-400' : 'text-slate-500'
              )}
            >
              {t('weather.issuedAt', language, { time: issuedTime })}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
