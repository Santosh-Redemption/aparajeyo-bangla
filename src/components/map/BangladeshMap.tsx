'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AttributionControl,
  Map as MapLibreMap,
  setWorkerUrl,
  type ErrorEvent as MapLibreErrorEvent,
  type GeoJSONSource,
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { FoodPinsFeatureCollection } from '@/features/food';
import type { TravelPinsFeatureCollection } from '@/features/travel';
import {
  getNewsTimeWindow,
  NEWS_CATEGORY_STYLE,
  type AlertOverlayFeatureCollection,
  type NewsDaySliceFeatureCollection,
  type NewsTimeWindow,
} from '@/features/news';
import { getAllDistrictSummaries } from '@/services/dataService';
import { getNewsService } from '@/services/newsClient';
import { getDataStatus } from '@/config/dataStatus';
import { DISTRICT_OFFICE_NAMES_BN } from '@/lib/districtOfficeCoords';
import { parseV2UrlState } from '@/lib/mapUrlState';
import { useMapStore } from '@/store/useMapStore';
import { useProgressionStore } from '@/store/useProgressionStore';
import type { DistrictSummary, Theme } from '@/types';
import { useSetMapInstance } from './MapContext';
import {
  BANGLADESH_BOUNDS,
  MAX_BOUNDS,
  MIN_ZOOM,
  STYLE_URLS,
  applyNewsCountsToCentroids,
  applyNewsCountsToDistricts,
  buildCentroidsCollection,
  buildCountryBorderCollection,
  colorizeDistrictFeatures,
  getAffectedDistrictSlugs,
  type MapDataSnapshot,
  type MapLayerContext,
  type NewsBloomBeatItem,
  type NewsBloomGroup,
  type NewsBloomStoryItem,
} from './layers';
import { buildTransformedStyle, installMapLayers, syncMapLayerState } from './installMapLayers';
import NewsBloomOverlay from './NewsBloomOverlay';
import { useDistrictInteractions } from './hooks/useDistrictInteractions';
import { useFoodPinsSync } from './hooks/useFoodPinsSync';
import { useTravelPinsSync } from './hooks/useTravelPinsSync';
import { useNewsPinsSync } from './hooks/useNewsPinsSync';
import { useAlertsSync } from './hooks/useAlertsSync';
import { useDevelopingEventsSync } from './hooks/useDevelopingEventsSync';
import { useDevelopingEventLayer } from './hooks/useDevelopingEventLayer';
import {
  useWeatherSync,
  type ActiveDistrictWeatherSnapshot,
} from './hooks/useWeatherSync';

// Explicit Worker URL for Next.js 16 Turbopack
if (typeof window !== 'undefined') {
  setWorkerUrl('/maplibre/maplibre-gl-worker.mjs');
}

const EXPOSE_TEST_HANDLE =
  process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_E2E === '1';

export default function BangladeshMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [mapInstance, setMapInstanceState] = useState<MapLibreMap | null>(null);
  const [districtsReady, setDistrictsReady] = useState(false);
  const [isThemeFading, setIsThemeFading] = useState(false);
  const setContextMap = useSetMapInstance();

  // Persistent GeoJSON & lookup refs preserved across theme swaps
  const enrichedGeoJsonRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const countryBorderGeoJsonRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const districtCentroidsGeoJsonRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const foodGeoJsonRef = useRef<FoodPinsFeatureCollection | null>(null);
  const travelGeoJsonRef = useRef<TravelPinsFeatureCollection | null>(null);
  const newsGeoJsonRef = useRef<NewsDaySliceFeatureCollection | null>(null);
  const newsBloomGroupsRef = useRef<Map<string, NewsBloomGroup>>(new Map());
  const [newsBloomGroups, setNewsBloomGroups] = useState<Map<string, NewsBloomGroup>>(
    () => new Map()
  );
  const alertGeoJsonRef = useRef<AlertOverlayFeatureCollection | null>(null);
  const [activeBloomState, setActiveBloomState] = useState<{
    id: string;
    scopeKey: string;
  } | null>(null);
  const [hoveredBloomState, setHoveredBloomState] = useState<{
    id: string;
    scopeKey: string;
  } | null>(null);
  const activeBloomIdRef = useRef<string | null>(null);
  const developingEventPinsRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const developingEventTrajectoryRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const summariesRef = useRef<Map<string, DistrictSummary>>(new Map());
  const hoveredDistrictRef = useRef<string | null>(null);
  const hoveredFoodIdRef = useRef<string | null>(null);
  const selectedFoodIdRef = useRef<string | null>(null);
  const hoveredTravelIdRef = useRef<string | null>(null);
  const selectedTravelIdRef = useRef<string | null>(null);
  const hoveredNewsIdRef = useRef<string | null>(null);
  const selectedNewsIdRef = useRef<string | null>(null);
  const hoveredAlertIdRef = useRef<string | null>(null);
  const selectedAlertIdRef = useRef<string | null>(null);
  const hoveredEventStepIdRef = useRef<string | null>(null);
  const selectedEventStepIdRef = useRef<string | null>(null);
  const weatherSnapshotsRef = useRef<Map<string, ActiveDistrictWeatherSnapshot>>(new Map());

  const theme = useMapStore((s) => s.theme);
  const language = useMapStore((s) => s.language);
  const selectedDistrictCode = useMapStore((s) => s.selectedDistrictCode);
  const lens = useMapStore((s) => s.lens);
  const previewLens = useMapStore((s) => s.previewLens);
  const effectiveLens = previewLens ?? lens;
  const overlays = useMapStore((s) => s.overlays);
  const weatherMetric = useMapStore((s) => s.weatherMetric);
  const travelShowNewsAlerts = useMapStore((s) => s.travelShowNewsAlerts);
  const newsCategories = useMapStore((s) => s.newsCategories);
  const newsDate = useMapStore((s) => s.newsDate);
  const newsScrubberMinute = useMapStore((s) => s.newsScrubberMinute);
  const selectedNewsPinId = useMapStore((s) => s.selectedNewsPinId);
  const newsColocatedCategory = useMapStore((s) => s.newsColocatedCategory);
  const openNewsPin = useMapStore((s) => s.openNewsPin);
  const openCoRenderedTravelAlertPin = useMapStore((s) => s.openCoRenderedTravelAlertPin);
  const openColocatedNews = useMapStore((s) => s.openColocatedNews);
  const activeDevelopingEventId = useMapStore((s) => s.activeDevelopingEventId);
  const activeDevelopingEventDetail = useMapStore((s) => s.activeDevelopingEventDetail);
  const selectedEventStepId = useMapStore((s) => s.selectedEventStepId);
  const showExploredLayer = useProgressionStore((s) => s.showExploredLayer);
  const visitedDistricts = useProgressionStore((s) => s.visitedDistricts);
  const exploredDistrictSlugs = useMemo(
    () => Object.keys(visitedDistricts),
    [visitedDistricts]
  );
  const newsTimeWindow = useMemo(
    () => getNewsTimeWindow(newsDate, newsScrubberMinute),
    [newsDate, newsScrubberMinute]
  );

  const currentThemeRef = useRef<Theme>(theme);
  const lastAppliedThemeRef = useRef<Theme>(theme);
  const currentLanguageRef = useRef(language);
  const selectedDistrictRef = useRef(selectedDistrictCode);
  const lensRef = useRef(effectiveLens);
  const overlaysRef = useRef(overlays);
  const weatherMetricRef = useRef(weatherMetric);
  const travelShowNewsAlertsRef = useRef(travelShowNewsAlerts);
  const newsCategoriesRef = useRef(newsCategories);
  const newsTimeWindowRef = useRef<NewsTimeWindow>(newsTimeWindow);
  const activeDevelopingEventIdRef = useRef(activeDevelopingEventId);
  const activeDevelopingEventDetailRef = useRef(activeDevelopingEventDetail);
  const selectedEventStepRef = useRef(selectedEventStepId);
  const showExploredLayerRef = useRef(showExploredLayer);
  const exploredDistrictSlugsRef = useRef(exploredDistrictSlugs);

  const bloomScopeKey = useMemo(
    () =>
      [
        effectiveLens,
        newsDate,
        newsScrubberMinute ?? 'live',
        newsCategories.join(','),
        travelShowNewsAlerts ? '1' : '0',
        activeDevelopingEventId ?? '',
      ].join('|'),
    [
      effectiveLens,
      newsDate,
      newsScrubberMinute,
      newsCategories,
      travelShowNewsAlerts,
      activeDevelopingEventId,
    ]
  );

  const activeBloomId =
    activeBloomState && activeBloomState.scopeKey === bloomScopeKey
      ? activeBloomState.id
      : null;
  const hoveredBloomId =
    hoveredBloomState && hoveredBloomState.scopeKey === bloomScopeKey
      ? hoveredBloomState.id
      : null;

  const bloomScopeKeyRef = useRef(bloomScopeKey);

  useLayoutEffect(() => {
    currentThemeRef.current = theme;
    currentLanguageRef.current = language;
    selectedDistrictRef.current = selectedDistrictCode;
    lensRef.current = effectiveLens;
    overlaysRef.current = overlays;
    weatherMetricRef.current = weatherMetric;
    travelShowNewsAlertsRef.current = travelShowNewsAlerts;
    newsCategoriesRef.current = newsCategories;
    newsTimeWindowRef.current = newsTimeWindow;
    activeBloomIdRef.current = activeBloomId;
    bloomScopeKeyRef.current = bloomScopeKey;
    activeDevelopingEventIdRef.current = activeDevelopingEventId;
    activeDevelopingEventDetailRef.current = activeDevelopingEventDetail;
    selectedEventStepRef.current = selectedEventStepId;
    showExploredLayerRef.current = showExploredLayer;
    exploredDistrictSlugsRef.current = exploredDistrictSlugs;
  }, [
    theme,
    language,
    selectedDistrictCode,
    effectiveLens,
    overlays,
    weatherMetric,
    travelShowNewsAlerts,
    newsCategories,
    newsTimeWindow,
    activeBloomId,
    bloomScopeKey,
    activeDevelopingEventId,
    activeDevelopingEventDetail,
    selectedEventStepId,
    showExploredLayer,
    exploredDistrictSlugs,
  ]);

  const getLayerContext = useCallback(
    (overrideTheme?: Theme): MapLayerContext => ({
      theme: overrideTheme ?? currentThemeRef.current,
      language: currentLanguageRef.current,
      lens: lensRef.current,
      overlays: overlaysRef.current,
      weatherMetric: weatherMetricRef.current,
      alertsStatus: getDataStatus('alerts'),
      hoveredDistrictCode: hoveredDistrictRef.current,
      selectedDistrictCode: selectedDistrictRef.current,
      hoveredFoodPinId: hoveredFoodIdRef.current,
      selectedFoodPinId: selectedFoodIdRef.current,
      hoveredTravelPinId: hoveredTravelIdRef.current,
      selectedTravelPinId: selectedTravelIdRef.current,
      travelShowNewsAlerts: travelShowNewsAlertsRef.current,
      newsCategories: newsCategoriesRef.current,
      newsTimeWindow: newsTimeWindowRef.current,
      newsBloomActiveId: activeBloomIdRef.current,
      hoveredNewsPinId: hoveredNewsIdRef.current,
      selectedNewsPinId: selectedNewsIdRef.current,
      hoveredAlertPinId: hoveredAlertIdRef.current,
      selectedAlertPinId: selectedAlertIdRef.current,
      developingEventActive: activeDevelopingEventIdRef.current !== null,
      developingEventTier: activeDevelopingEventDetailRef.current?.sensitivity_tier,
      developingEventAffectedSlugs:
        activeDevelopingEventIdRef.current !== null
          ? getAffectedDistrictSlugs(activeDevelopingEventDetailRef.current)
          : [],
      hoveredEventStepId: hoveredEventStepIdRef.current,
      selectedEventStepId: selectedEventStepRef.current,
      showExploredLayer: showExploredLayerRef.current,
      exploredDistrictSlugs: exploredDistrictSlugsRef.current,
    }),
    []
  );

  const getDataSnapshot = useCallback(
    (): MapDataSnapshot => ({
      districts: enrichedGeoJsonRef.current,
      countryBorder: countryBorderGeoJsonRef.current,
      centroids: districtCentroidsGeoJsonRef.current,
      foodPins: foodGeoJsonRef.current,
      travelPins: travelGeoJsonRef.current,
      newsPins: newsGeoJsonRef.current,
      alertPins: alertGeoJsonRef.current,
      developingEventPins: developingEventPinsRef.current,
      developingEventTrajectory: developingEventTrajectoryRef.current,
    }),
    []
  );

  const handleOpenBloom = useCallback((id: string) => {
    const scopeKey = bloomScopeKeyRef.current;
    setHoveredBloomState(null);
    setActiveBloomState((prev) =>
      prev && prev.id === id && prev.scopeKey === scopeKey ? null : { id, scopeKey }
    );
  }, []);

  const handleCloseBloom = useCallback(() => {
    setActiveBloomState(null);
    setHoveredBloomState(null);
  }, []);

  const handleHoverBloom = useCallback((id: string | null) => {
    if (!id) {
      setHoveredBloomState(null);
      return;
    }
    setHoveredBloomState({ id, scopeKey: bloomScopeKeyRef.current });
  }, []);

  const handleBloomGroupsUpdated = useCallback(() => {
    const nextGroups = new Map(newsBloomGroupsRef.current);
    setNewsBloomGroups(nextGroups);
    setActiveBloomState((prev) => (prev && !nextGroups.has(prev.id) ? null : prev));
    setHoveredBloomState((prev) => (prev && !nextGroups.has(prev.id) ? null : prev));
  }, []);

  const { flyToDistrict } = useDistrictInteractions({
    map: mapInstance,
    containerRef,
    tooltipRef,
    enrichedGeoJsonRef,
    hoveredDistrictRef,
    hoveredFoodIdRef,
    selectedFoodIdRef,
    hoveredTravelIdRef,
    selectedTravelIdRef,
    hoveredNewsIdRef,
    selectedNewsIdRef,
    activeBloomIdRef,
    onOpenBloom: handleOpenBloom,
    onCloseBloom: handleCloseBloom,
    onHoverBloom: handleHoverBloom,
    hoveredAlertIdRef,
    selectedAlertIdRef,
    hoveredEventStepIdRef,
    weatherSnapshotsRef,
  });
  const flyToDistrictRef = useRef(flyToDistrict);
  useLayoutEffect(() => {
    flyToDistrictRef.current = flyToDistrict;
  }, [flyToDistrict]);

  useFoodPinsSync({
    map: mapInstance,
    containerRef,
    foodGeoJsonRef,
    selectedFoodIdRef,
  });

  useTravelPinsSync({
    map: mapInstance,
    containerRef,
    travelGeoJsonRef,
    selectedTravelIdRef,
  });

  useNewsPinsSync({
    map: mapInstance,
    containerRef,
    enrichedGeoJsonRef,
    districtCentroidsGeoJsonRef,
    newsGeoJsonRef,
    newsBloomGroupsRef,
    onBloomGroupsUpdated: handleBloomGroupsUpdated,
    selectedNewsIdRef,
    districtsReady,
  });

  useAlertsSync({
    map: mapInstance,
    containerRef,
    enrichedGeoJsonRef,
    districtCentroidsGeoJsonRef,
    alertGeoJsonRef,
    selectedAlertIdRef,
    districtsReady,
  });

  useDevelopingEventsSync();

  useDevelopingEventLayer({
    map: mapInstance,
    containerRef,
    enrichedGeoJsonRef,
    developingEventPinsRef,
    developingEventTrajectoryRef,
    selectedEventStepIdRef,
  });

  useWeatherSync({
    map: mapInstance,
    districtsReady,
    weatherSnapshotsRef,
  });

  // Sync WebGL Soft Dim + active-node exclusion whenever the bloom selection changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getStyle()) return;
    syncMapLayerState(map, getLayerContext());
  }, [activeBloomId, getLayerContext]);

  // Auto-dismiss bloom when zooming out into Supercluster range
  useEffect(() => {
    if (!mapInstance) return;
    const handleZoom = () => {
      if (mapInstance.getZoom() <= 10.05) {
        setActiveBloomState(null);
        setHoveredBloomState(null);
      }
    };
    mapInstance.on('zoom', handleZoom);
    return () => {
      mapInstance.off('zoom', handleZoom);
    };
  }, [mapInstance]);

  const activeBloomGroup = useMemo(
    () => (activeBloomId ? newsBloomGroups.get(activeBloomId) ?? null : null),
    [activeBloomId, newsBloomGroups]
  );

  const hoveredBloomGroup = useMemo(
    () => (hoveredBloomId ? newsBloomGroups.get(hoveredBloomId) ?? null : null),
    [hoveredBloomId, newsBloomGroups]
  );

  const handleSelectBloomStory = useCallback(
    (story: NewsBloomStoryItem) => {
      if (lensRef.current === 'travel') {
        openCoRenderedTravelAlertPin(story.id, story.coordinates);
      } else {
        openNewsPin(story.id, story.coordinates);
      }
    },
    [openCoRenderedTravelAlertPin, openNewsPin]
  );

  const handleSelectBloomBeat = useCallback(
    (beat: NewsBloomBeatItem, group: NewsBloomGroup) => {
      const isTravel = lensRef.current === 'travel';
      const isBn = currentLanguageRef.current === 'bn';
      const catMeta = NEWS_CATEGORY_STYLE[beat.category] ?? NEWS_CATEGORY_STYLE.other;
      const catLabel = isBn ? catMeta.label_bn : catMeta.label_en;
      const slug = group.districtSlug;
      const districtName =
        slug && Object.prototype.hasOwnProperty.call(DISTRICT_OFFICE_NAMES_BN, slug)
          ? isBn
            ? DISTRICT_OFFICE_NAMES_BN[slug].bn
            : DISTRICT_OFFICE_NAMES_BN[slug].en
          : '';
      const scopeLabel =
        group.kind === 'dc_orbital'
          ? districtName
            ? isBn
              ? `জেলা প্রশাসকের কার্যালয় · ${districtName} · ${catLabel}`
              : `DC Office · ${districtName} · ${catLabel}`
            : catLabel
          : districtName
            ? `${districtName} · ${catLabel}`
            : catLabel;
      openColocatedNews(slug, beat.memberIds, isTravel, {
        initialCategory: beat.category,
        scopeLabel,
      });
    },
    [openColocatedNews]
  );

  const handleSelectAllBloomGroup = useCallback(
    (group: NewsBloomGroup) => {
      const isTravel = lensRef.current === 'travel';
      const isBn = currentLanguageRef.current === 'bn';
      const label = isBn ? group.labelBn : group.labelEn;
      openColocatedNews(group.districtSlug, group.memberIds, isTravel, {
        initialCategory: 'all',
        scopeLabel: label,
      });
    },
    [openColocatedNews]
  );

  // Sync opt-in GPU "Explored Districts" illumination layer immediately on stamp/toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !districtsReady) return;
    if (!map.getStyle()) return;
    syncMapLayerState(map, getLayerContext());
  }, [districtsReady, showExploredLayer, exploredDistrictSlugs, getLayerContext]);

  // Initialise MapLibre canvas once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialTheme = currentThemeRef.current;
    const urlCamera =
      typeof window !== 'undefined'
        ? parseV2UrlState(window.location.search).camera
        : null;

    const map = new MapLibreMap({
      container: containerRef.current,
      style: STYLE_URLS[initialTheme],
      ...(urlCamera
        ? {
          center: urlCamera.center,
          zoom: urlCamera.zoom ?? 12,
        }
        : {
          bounds: BANGLADESH_BOUNDS,
          fitBoundsOptions: {
            padding: { top: 80, bottom: 40, left: 80, right: 40 },
          },
        }),
      minZoom: MIN_ZOOM,
      maxZoom: 17,
      maxBounds: MAX_BOUNDS,
      attributionControl: false,
      transformStyle: (_previousStyle, nextStyle): StyleSpecification =>
        buildTransformedStyle(nextStyle, getLayerContext(), getDataSnapshot()),
    });

    mapRef.current = map;
    setMapInstanceState(map);
    setContextMap(map);

    if (EXPOSE_TEST_HANDLE) {
      (window as unknown as Record<string, unknown>).__aparajeyo_map = map;
    }

    const compactAttribution =
      typeof window !== 'undefined' && window.innerWidth < 768;
    map.addControl(
      new AttributionControl({ compact: compactAttribution }),
      'bottom-right'
    );

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(containerRef.current);

    map.on('error', (e: MapLibreErrorEvent) => {
      console.error('[MapLibre]', e?.error || e);
    });

    // Idempotently ensure custom sources, layers, visibility & filters after any style load
    const ensureInstalled = () => {
      installMapLayers(map, getLayerContext(), getDataSnapshot());
    };
    map.on('style.load', ensureInstalled);
    map.on('idle', ensureInstalled);

    // Initial district GeoJSON & summaries fetch
    map.on('load', async () => {
      try {
        const [geojsonRes, summaries] = await Promise.all([
          fetch('/data/bangladesh-districts.geojson').then((r) => r.json()),
          getAllDistrictSummaries(),
        ]);

        const geojson = geojsonRes as GeoJSON.FeatureCollection;
        for (const s of summaries) {
          summariesRef.current.set(s.districtCode, s);
        }

        geojson.features.forEach((f, i) => {
          f.id = f.properties?.district_code || i;
        });

        colorizeDistrictFeatures(geojson, summariesRef.current);
        let enrichedDistricts: GeoJSON.FeatureCollection = geojson;
        if (getNewsService() !== null) {
          enrichedDistricts = applyNewsCountsToDistricts(
            enrichedDistricts,
            newsGeoJsonRef.current,
            newsTimeWindowRef.current
          );
        }
        enrichedGeoJsonRef.current = enrichedDistricts;
        const countryBorder = buildCountryBorderCollection(enrichedDistricts);
        countryBorderGeoJsonRef.current = countryBorder;
        let centroids: GeoJSON.FeatureCollection = buildCentroidsCollection(
          enrichedDistricts,
          summariesRef.current
        );
        if (getNewsService() !== null) {
          centroids = applyNewsCountsToCentroids(
            centroids,
            newsGeoJsonRef.current,
            newsTimeWindowRef.current
          );
        }
        districtCentroidsGeoJsonRef.current = centroids;

        const distSrc = map.getSource('bangladesh-districts') as GeoJSONSource | undefined;
        if (distSrc) {
          distSrc.setData(enrichedDistricts);
        }

        const borderSrc = map.getSource('bangladesh-country-border') as GeoJSONSource | undefined;
        if (borderSrc) {
          borderSrc.setData(countryBorder);
        }

        const centSrc = map.getSource('district-centroids') as GeoJSONSource | undefined;
        if (centSrc) {
          centSrc.setData(centroids);
        }

        installMapLayers(map, getLayerContext(), getDataSnapshot());
        setDistrictsReady(true);

        if (
          selectedDistrictRef.current &&
          !selectedFoodIdRef.current &&
          !selectedTravelIdRef.current &&
          !selectedNewsIdRef.current &&
          !selectedAlertIdRef.current &&
          !urlCamera
        ) {
          flyToDistrictRef.current(selectedDistrictRef.current);
        }
      } catch (err) {
        console.error('[Aparajeyo MapLibre] Failed to load initial district data:', err);
      }
    });

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      setMapInstanceState(null);
      setContextMap(null);
      if (EXPOSE_TEST_HANDLE) {
        delete (window as unknown as Record<string, unknown>).__aparajeyo_map;
      }
    };
  }, [getLayerContext, getDataSnapshot, setContextMap]);

  // Theme switch: rebuild style via transformStyle and re-run idempotent installMapLayers on style.load
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (theme === lastAppliedThemeRef.current) return;
    lastAppliedThemeRef.current = theme;

    const nextTheme = theme;
    let cancelled = false;
    setIsThemeFading(true);
    const fallbackTimer = window.setTimeout(() => {
      if (!cancelled) setIsThemeFading(false);
    }, 450);

    map.setStyle(STYLE_URLS[nextTheme], {
      diff: false,
      transformStyle: (_previousStyle, nextStyle): StyleSpecification =>
        buildTransformedStyle(nextStyle, getLayerContext(nextTheme), getDataSnapshot()),
    });

    const handleStyleLoad = () => {
      window.clearTimeout(fallbackTimer);
      if (cancelled) return;
      installMapLayers(map, getLayerContext(nextTheme), getDataSnapshot());
      setIsThemeFading(false);
    };

    map.once('style.load', handleStyleLoad);

    return () => {
      cancelled = true;
      window.clearTimeout(fallbackTimer);
      map.off('style.load', handleStyleLoad);
    };
  }, [theme, getLayerContext, getDataSnapshot]);

  return (
    <>
      <div
        ref={containerRef}
        className="fixed inset-0 z-0 w-full h-full transition-opacity duration-300 ease-out"
        style={{ opacity: isThemeFading ? 0.35 : 1 }}
      />
      <NewsBloomOverlay
        map={mapInstance}
        theme={theme}
        language={language}
        activeGroup={activeBloomGroup}
        hoveredGroup={hoveredBloomGroup}
        selectedStoryId={selectedNewsPinId}
        selectedBeat={newsColocatedCategory}
        onClose={handleCloseBloom}
        onSelectStory={handleSelectBloomStory}
        onSelectBeat={handleSelectBloomBeat}
        onSelectAllGroup={handleSelectAllBloomGroup}
      />
      {/* Floating Tooltip (Bengal Editorial flat 1px surface when Weather overlay is active) */}
      <div
        ref={tooltipRef}
        data-testid="map-tooltip"
        className={
          overlays.weather
            ? theme === 'dark'
              ? 'pointer-events-none fixed z-[9999] hidden rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 shadow-md'
              : 'pointer-events-none fixed z-[9999] hidden rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 shadow-md'
            : 'pointer-events-none fixed z-[9999] hidden rounded-xl border border-slate-700/80 bg-slate-950/90 px-3.5 py-2.5 shadow-2xl backdrop-blur-xl'
        }
        style={{ minWidth: 168, maxWidth: 288 }}
      />
    </>
  );
}
