'use client';

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import type {
  ComfortTier,
  RainLevel,
  WeatherOverlayDistrict,
  WeatherOverlayResponse,
} from '@/features/weather';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import {
  resolveWeatherSlotIndex,
  slotIndexToBstHour,
} from '@/lib/weatherUi';
import { getWeatherService, subscribeWeatherFallback } from '@/services/weatherClient';
import { useMapStore } from '@/store/useMapStore';

export interface ActiveDistrictWeatherSnapshot {
  readonly districtId: string;
  readonly nameEn: string;
  readonly nameBn: string;
  readonly bstHour: number;
  readonly slotIndex: number;
  readonly precipMm: number;
  readonly precipProb: number;
  readonly tempC: number;
  readonly apparentC: number;
  readonly weatherCode: number;
  readonly rainLevel24h: RainLevel;
  readonly rain24hTotalMm: number;
  readonly comfortTier: ComfortTier;
}

export interface UseWeatherSyncParams {
  map: MapLibreMap | null;
  districtsReady: boolean;
  weatherSnapshotsRef: React.MutableRefObject<Map<string, ActiveDistrictWeatherSnapshot>>;
}

/**
 * Loads the 64-district 24h weather overlay payload once via `weatherClient` and drives
 * MapLibre `bangladesh-districts` polygon fills via `map.setFeatureState()`.
 * Scrubbing `weatherHour` updates all 64 polygons in memory at 60fps with zero network calls.
 */
export function useWeatherSync({
  map,
  districtsReady,
  weatherSnapshotsRef,
}: UseWeatherSyncParams): void {
  const weatherOn = useMapStore((s) => Boolean(s.overlays.weather));
  const weatherHour = useMapStore((s) => s.weatherHour);
  const weatherOverlay = useMapStore((s) => s.weatherOverlay);
  const weatherSource = useMapStore((s) => s.weatherStatus.source);
  const weatherReloadSeq = useMapStore((s) => s.weatherReloadSeq);
  const theme = useMapStore((s) => s.theme);
  const setWeatherOverlay = useMapStore((s) => s.setWeatherOverlay);
  const setWeatherStatus = useMapStore((s) => s.setWeatherStatus);

  const bySlugRef = useRef<Map<string, WeatherOverlayDistrict>>(new Map());
  const overlayRef = useRef<WeatherOverlayResponse | null>(weatherOverlay);
  const hourRef = useRef<number | null>(weatherHour);
  const mockRetryAttemptedRef = useRef(false);

  useLayoutEffect(() => {
    overlayRef.current = weatherOverlay;
    hourRef.current = weatherHour;
  }, [weatherOverlay, weatherHour]);

  // Track fallback notifications from the singleton WeatherService
  useEffect(() => {
    return subscribeWeatherFallback((event) => {
      setWeatherStatus({
        source: event.kind === 'mock' ? 'mock' : 'stale',
      });
    });
  }, [setWeatherStatus]);

  // Reset mock retry guard whenever weather overlay is toggled off
  useEffect(() => {
    if (!weatherOn) {
      mockRetryAttemptedRef.current = false;
    }
  }, [weatherOn]);

  // Preload 64-district 24h overlay payload when weather overlay turns on.
  // If an earlier transient failure locked in mock data, re-attempt live fetch once when toggled back on.
  useEffect(() => {
    if (!weatherOn) return;
    const needsInitialLoad = weatherOverlay === null;
    const shouldRetryMock =
      weatherSource === 'mock' &&
      !mockRetryAttemptedRef.current &&
      getWeatherService().isLiveConfigured();
    if (!needsInitialLoad && !shouldRetryMock) return;
    if (shouldRetryMock) {
      mockRetryAttemptedRef.current = true;
    }

    let cancelled = false;
    let fallbackDetected: 'stale' | 'mock' | null = null;
    const unsub = subscribeWeatherFallback((ev) => {
      fallbackDetected = ev.kind;
    });

    setWeatherStatus({ loading: true, error: null });
    getWeatherService()
      .getWeatherOverlay()
      .then((payload) => {
        if (cancelled) return;
        setWeatherOverlay(payload);
        setWeatherStatus({
          loading: false,
          source: fallbackDetected ?? getWeatherService().getSource(),
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setWeatherStatus({
          loading: false,
          error: err instanceof Error ? err.message : 'Unable to load weather overlay.',
        });
      })
      .finally(() => {
        unsub();
      });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [
    weatherOn,
    weatherOverlay,
    weatherSource,
    weatherReloadSeq,
    setWeatherOverlay,
    setWeatherStatus,
  ]);

  // Index 64 districts by GeoJSON `district_code` slug once per overlay payload
  useEffect(() => {
    const nextMap = new Map<string, WeatherOverlayDistrict>();
    if (weatherOverlay) {
      for (const dist of weatherOverlay.districts) {
        const slug = districtPcodeToSlug(dist.district_id);
        if (slug) {
          nextMap.set(slug, dist);
        }
      }
    }
    bySlugRef.current = nextMap;
  }, [weatherOverlay]);

  const applyFeatureStates = useCallback(
    (
      targetMap: MapLibreMap | null,
      overlay: WeatherOverlayResponse | null,
      selectedHour: number | null
    ) => {
      if (!overlay) {
        weatherSnapshotsRef.current.clear();
        return;
      }

      const slotIndex = resolveWeatherSlotIndex(overlay.window_start, selectedHour);
      const bstHour = slotIndexToBstHour(overlay.window_start, slotIndex);
      const canPushToMap = Boolean(
        targetMap && targetMap.getStyle() && targetMap.getSource('bangladesh-districts')
      );

      const nextSnapshots = new Map<string, ActiveDistrictWeatherSnapshot>();

      for (const [slug, dist] of bySlugRef.current.entries()) {
        const tuple = dist.hourly_24h[slotIndex] ?? dist.hourly_24h[0];
        const precipMm = tuple ? tuple[0] : 0;
        const precipProb = tuple ? tuple[1] : 0;
        const tempC = tuple ? tuple[2] : dist.temperature_c;
        const apparentC = tuple ? tuple[3] : dist.apparent_temperature_c;
        const weatherCode = tuple ? tuple[4] : dist.weather_code;

        nextSnapshots.set(slug, {
          districtId: dist.district_id,
          nameEn: dist.name_en,
          nameBn: dist.name_bn,
          bstHour,
          slotIndex,
          precipMm,
          precipProb,
          tempC,
          apparentC,
          weatherCode,
          rainLevel24h: dist.rain_level_24h,
          rain24hTotalMm: dist.rain_24h_total_mm,
          comfortTier: dist.comfort_tier,
        });

        if (canPushToMap && targetMap) {
          try {
            targetMap.setFeatureState(
              { source: 'bangladesh-districts', id: slug },
              {
                weatherReady: true,
                precipMm,
                precipProb,
                tempC,
                apparentC,
                weatherCode,
              }
            );
          } catch {
            // Ignore transient style swap before source finishes hydrating
          }
        }
      }

      weatherSnapshotsRef.current = nextSnapshots;
    },
    [weatherSnapshotsRef]
  );

  // Push all 64 feature-states in memory whenever payload, scrubbed BST hour, districts, or theme updates
  useEffect(() => {
    applyFeatureStates(map, weatherOverlay, weatherHour);
  }, [map, weatherOverlay, weatherHour, districtsReady, theme, applyFeatureStates]);

  // Re-apply feature-states cleanly after MapLibre basemap theme swaps (`style.load`)
  useEffect(() => {
    if (!map) return;
    const handleStyleLoad = () => {
      applyFeatureStates(map, overlayRef.current, hourRef.current);
    };
    map.on('style.load', handleStyleLoad);
    return () => {
      map.off('style.load', handleStyleLoad);
    };
  }, [map, applyFeatureStates]);
}
