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
import './pinBloom.css';
import './crisisOverlay.css';
import type { FoodPinsFeatureCollection } from '@/features/food';
import type { TravelPinsFeatureCollection } from '@/features/travel';
import {
  getNewsTimeWindow,
  NEWS_CATEGORY_STYLE,
  type AlertCategory,
  type AlertOverlayFeatureCollection,
  type NewsDaySliceFeatureCollection,
  type NewsTimeWindow,
} from '@/features/news';
import { getAllDistrictSummaries } from '@/services/dataService';
import { getNewsService } from '@/services/newsClient';
import { getDataStatus } from '@/config/dataStatus';
import { DISTRICT_OFFICE_NAMES_BN } from '@/lib/districtOfficeCoords';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { loadDistrictGeo } from '@/lib/loadDistrictGeo';
import { parseV2UrlState } from '@/lib/mapUrlState';
import { t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { useProgressionStore } from '@/store/useProgressionStore';
import type { DistrictSummary, Theme } from '@/types';
import { useSetMapInstance } from './MapContext';
import {
  BANGLADESH_BOUNDS,
  MAX_BOUNDS,
  MIN_ZOOM,
  EXTERIOR_VEIL_SOURCE_ID,
  STYLE_URLS,
  applyNewsCountsToCentroids,
  applyNewsCountsToDistricts,
  buildCentroidsCollection,
  buildCountryBorderCollection,
  buildExteriorVeilCollection,
  colorizeDistrictFeatures,
  getAffectedDistrictSlugs,
  type AlertBloomGroup,
  type FoodBloomGroup,
  type MapDataSnapshot,
  type MapLayerContext,
  type NewsBloomBeatItem,
  type NewsBloomGroup,
  type NewsBloomStoryItem,
  type TravelBloomGroup,
} from './layers';
import { buildTransformedStyle, installMapLayers, syncMapLayerState } from './installMapLayers';
import { advanceZoomWaterMark, shouldDismissBloomOnZoom } from './bloomEventGuards';
import NewsBloomOverlay from './NewsBloomOverlay';
import CrisisMapOverlay from './CrisisMapOverlay';
import {
  countEventUpdatesByDistrictSlug,
  shouldUseCrisisClusterMode,
} from './crisisLayout';
import PinBloomOverlay, {
  alertGroupToBloomModel,
  foodGroupToBloomModel,
  travelGroupToBloomModel,
  type PinBloomBadgeItem,
  type PinBloomCategorySlice,
  type PinBloomModel,
  type PinBloomOverlayKind,
} from './PinBloomOverlay';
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
  const publishDistrictsReady = useMapStore((s) => s.setDistrictsReady);
  useEffect(() => {
    publishDistrictsReady(districtsReady);
    return () => publishDistrictsReady(false);
  }, [districtsReady, publishDistrictsReady]);
  const [isThemeFading, setIsThemeFading] = useState(false);
  const [boundariesFailed, setBoundariesFailed] = useState(false);
  const retryBoundariesRef = useRef<() => void>(() => {});
  const setContextMap = useSetMapInstance();

  // Persistent GeoJSON & lookup refs preserved across theme swaps
  const enrichedGeoJsonRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const countryBorderGeoJsonRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const exteriorVeilGeoJsonRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const districtCentroidsGeoJsonRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const foodGeoJsonRef = useRef<FoodPinsFeatureCollection | null>(null);
  const foodBloomGroupsRef = useRef<Map<string, FoodBloomGroup>>(new Map());
  const [foodBloomGroups, setFoodBloomGroups] = useState<Map<string, FoodBloomGroup>>(
    () => new Map()
  );
  const travelGeoJsonRef = useRef<TravelPinsFeatureCollection | null>(null);
  const travelBloomGroupsRef = useRef<Map<string, TravelBloomGroup>>(new Map());
  const [travelBloomGroups, setTravelBloomGroups] = useState<Map<string, TravelBloomGroup>>(
    () => new Map()
  );
  const newsGeoJsonRef = useRef<NewsDaySliceFeatureCollection | null>(null);
  const newsBloomGroupsRef = useRef<Map<string, NewsBloomGroup>>(new Map());
  const [newsBloomGroups, setNewsBloomGroups] = useState<Map<string, NewsBloomGroup>>(
    () => new Map()
  );
  const alertGeoJsonRef = useRef<AlertOverlayFeatureCollection | null>(null);
  const alertBloomGroupsRef = useRef<Map<string, AlertBloomGroup>>(new Map());
  const foodMemberRepMapRef = useRef<Map<string, string>>(new Map());
  const travelMemberRepMapRef = useRef<Map<string, string>>(new Map());
  const newsMemberRepMapRef = useRef<Map<string, string>>(new Map());
  const alertMemberRepMapRef = useRef<Map<string, string>>(new Map());
  const [alertBloomGroups, setAlertBloomGroups] = useState<Map<string, AlertBloomGroup>>(
    () => new Map()
  );
  const [activeBloomState, setActiveBloomState] = useState<{
    id: string;
    scopeKey: string;
  } | null>(null);
  const [hoveredBloomState, setHoveredBloomState] = useState<{
    id: string;
    scopeKey: string;
  } | null>(null);
  const activeBloomIdRef = useRef<string | null>(null);
  const [activeOverlayBloomState, setActiveOverlayBloomState] = useState<{
    overlay: PinBloomOverlayKind;
    id: string;
    scopeKey: string;
  } | null>(null);
  const [hoveredOverlayBloomState, setHoveredOverlayBloomState] = useState<{
    overlay: PinBloomOverlayKind;
    id: string;
    scopeKey: string;
  } | null>(null);
  const activeOverlayBloomRef = useRef<{
    overlay: PinBloomOverlayKind;
    id: string;
  } | null>(null);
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
  const foodCategories = useMapStore((s) => s.foodCategories);
  const foodHasVideoOnly = useMapStore((s) => s.foodHasVideoOnly);
  const foodDistrictPcode = useMapStore((s) => s.foodDistrictPcode);
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const openFoodPin = useMapStore((s) => s.openFoodPin);
  const openColocatedFood = useMapStore((s) => s.openColocatedFood);
  const travelCategories = useMapStore((s) => s.travelCategories);
  const travelSeasons = useMapStore((s) => s.travelSeasons);
  const travelHasVideoOnly = useMapStore((s) => s.travelHasVideoOnly);
  const travelDistrictPcode = useMapStore((s) => s.travelDistrictPcode);
  const selectedTravelPinId = useMapStore((s) => s.selectedTravelPinId);
  const openTravelPin = useMapStore((s) => s.openTravelPin);
  const openColocatedTravel = useMapStore((s) => s.openColocatedTravel);
  const alertCategories = useMapStore((s) => s.alertCategories);
  const alertSeverities = useMapStore((s) => s.alertSeverities);
  const alertHighPriorityOnly = useMapStore((s) => s.alertHighPriorityOnly);
  const alertShowNational = useMapStore((s) => s.alertShowNational);
  const selectedAlertId = useMapStore((s) => s.selectedAlertId);
  const openAlertDetail = useMapStore((s) => s.openAlertDetail);
  const selectDistrict = useMapStore((s) => s.selectDistrict);
  const setAlertCategories = useMapStore((s) => s.setAlertCategories);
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
  const selectedEventBstDate = useMapStore((s) => s.selectedEventBstDate);
  const selectedEventStepId = useMapStore((s) => s.selectedEventStepId);
  const eventMapView = useMapStore((s) => s.eventMapView);
  const eventShowDistrictHeat = useMapStore((s) => s.eventShowDistrictHeat);
  const eventAutoDissolveHeatmap = useMapStore((s) => s.eventAutoDissolveHeatmap);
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
  const selectedEventBstDateRef = useRef(selectedEventBstDate);
  const selectedEventStepRef = useRef(selectedEventStepId);
  const eventMapViewRef = useRef(eventMapView);
  const eventShowDistrictHeatRef = useRef(eventShowDistrictHeat);
  const eventAutoDissolveHeatmapRef = useRef(eventAutoDissolveHeatmap);
  const showExploredLayerRef = useRef(showExploredLayer);
  const exploredDistrictSlugsRef = useRef(exploredDistrictSlugs);

  const bloomScopeKey = useMemo(
    () =>
      [
        lens,
        newsDate,
        newsScrubberMinute ?? 'live',
        newsCategories.join(','),
        travelShowNewsAlerts ? '1' : '0',
        activeDevelopingEventId ?? '',
      ].join('|'),
    [
      lens,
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

  const overlayBloomScopeKey = useMemo(
    () =>
      [
        lens,
        foodCategories.join(','),
        foodHasVideoOnly ? '1' : '0',
        foodDistrictPcode ?? '',
        travelCategories.join(','),
        travelSeasons.join(','),
        travelHasVideoOnly ? '1' : '0',
        travelDistrictPcode ?? '',
        overlays.alerts ? '1' : '0',
        alertCategories.join(','),
        alertSeverities.join(','),
        alertHighPriorityOnly ? '1' : '0',
        alertShowNational ? '1' : '0',
      ].join('|'),
    [
      lens,
      foodCategories,
      foodHasVideoOnly,
      foodDistrictPcode,
      travelCategories,
      travelSeasons,
      travelHasVideoOnly,
      travelDistrictPcode,
      overlays.alerts,
      alertCategories,
      alertSeverities,
      alertHighPriorityOnly,
      alertShowNational,
    ]
  );

  const activeOverlayBloomOverlay =
    activeOverlayBloomState && activeOverlayBloomState.scopeKey === overlayBloomScopeKey
      ? activeOverlayBloomState.overlay
      : null;
  const activeOverlayBloomId =
    activeOverlayBloomState && activeOverlayBloomState.scopeKey === overlayBloomScopeKey
      ? activeOverlayBloomState.id
      : null;
  const activeOverlayBloom = useMemo(
    () =>
      activeOverlayBloomOverlay && activeOverlayBloomId
        ? { overlay: activeOverlayBloomOverlay, id: activeOverlayBloomId }
        : null,
    [activeOverlayBloomOverlay, activeOverlayBloomId]
  );

  const hoveredOverlayBloomOverlay =
    hoveredOverlayBloomState && hoveredOverlayBloomState.scopeKey === overlayBloomScopeKey
      ? hoveredOverlayBloomState.overlay
      : null;
  const hoveredOverlayBloomId =
    hoveredOverlayBloomState && hoveredOverlayBloomState.scopeKey === overlayBloomScopeKey
      ? hoveredOverlayBloomState.id
      : null;
  const hoveredOverlayBloom = useMemo(
    () =>
      hoveredOverlayBloomOverlay && hoveredOverlayBloomId
        ? { overlay: hoveredOverlayBloomOverlay, id: hoveredOverlayBloomId }
        : null,
    [hoveredOverlayBloomOverlay, hoveredOverlayBloomId]
  );

  const overlayBloomScopeKeyRef = useRef(overlayBloomScopeKey);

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
    activeOverlayBloomRef.current = activeOverlayBloom;
    overlayBloomScopeKeyRef.current = overlayBloomScopeKey;
    activeDevelopingEventIdRef.current = activeDevelopingEventId;
    activeDevelopingEventDetailRef.current = activeDevelopingEventDetail;
    selectedEventBstDateRef.current = selectedEventBstDate;
    selectedEventStepRef.current = selectedEventStepId;
    eventMapViewRef.current = eventMapView;
    eventShowDistrictHeatRef.current = eventShowDistrictHeat;
    eventAutoDissolveHeatmapRef.current = eventAutoDissolveHeatmap;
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
    activeOverlayBloom,
    overlayBloomScopeKey,
    activeDevelopingEventId,
    activeDevelopingEventDetail,
    selectedEventBstDate,
    selectedEventStepId,
    eventMapView,
    eventShowDistrictHeat,
    eventAutoDissolveHeatmap,
    showExploredLayer,
    exploredDistrictSlugs,
  ]);

  const getLayerContext = useCallback(
    (overrideTheme?: Theme): MapLayerContext => {
      // Selected IDs may be co-located member IDs; feature-state lives on the representative ID.
      const resolveRepId = (
        repMapRef: React.MutableRefObject<Map<string, string>>,
        id: string | null
      ): string | null => (id ? (repMapRef.current.get(id) ?? id) : null);
      return {
      theme: overrideTheme ?? currentThemeRef.current,
      language: currentLanguageRef.current,
      lens: lensRef.current,
      overlays: overlaysRef.current,
      weatherMetric: weatherMetricRef.current,
      alertsStatus: getDataStatus('alerts'),
      hoveredDistrictCode: hoveredDistrictRef.current,
      selectedDistrictCode: selectedDistrictRef.current,
      hoveredFoodPinId: hoveredFoodIdRef.current,
      selectedFoodPinId: resolveRepId(foodMemberRepMapRef, selectedFoodIdRef.current),
      foodBloomActiveId:
        activeOverlayBloomRef.current?.overlay === 'food'
          ? activeOverlayBloomRef.current.id
          : null,
      hoveredTravelPinId: hoveredTravelIdRef.current,
      selectedTravelPinId: resolveRepId(travelMemberRepMapRef, selectedTravelIdRef.current),
      travelBloomActiveId:
        activeOverlayBloomRef.current?.overlay === 'travel'
          ? activeOverlayBloomRef.current.id
          : null,
      travelShowNewsAlerts: travelShowNewsAlertsRef.current,
      newsCategories: newsCategoriesRef.current,
      newsTimeWindow: newsTimeWindowRef.current,
      newsBloomActiveId: activeBloomIdRef.current,
      hoveredNewsPinId: hoveredNewsIdRef.current,
      selectedNewsPinId: resolveRepId(newsMemberRepMapRef, selectedNewsIdRef.current),
      hoveredAlertPinId: hoveredAlertIdRef.current,
      selectedAlertPinId: resolveRepId(alertMemberRepMapRef, selectedAlertIdRef.current),
      alertBloomActiveId:
        activeOverlayBloomRef.current?.overlay === 'alerts'
          ? activeOverlayBloomRef.current.id
          : null,
      developingEventActive: activeDevelopingEventIdRef.current !== null,
      developingEventTier: activeDevelopingEventDetailRef.current?.sensitivity_tier,
      developingEventAffectedSlugs:
        activeDevelopingEventIdRef.current !== null
          ? getAffectedDistrictSlugs(activeDevelopingEventDetailRef.current)
          : [],
      developingEventMapView: eventMapViewRef.current,
      developingEventClustered:
        activeDevelopingEventIdRef.current !== null &&
        shouldUseCrisisClusterMode(
          activeDevelopingEventDetailRef.current,
          selectedEventBstDateRef.current,
          eventMapViewRef.current
        ),
      developingEventDistrictCounts:
        activeDevelopingEventIdRef.current !== null
          ? countEventUpdatesByDistrictSlug(
              activeDevelopingEventDetailRef.current,
              selectedEventBstDateRef.current
            )
          : undefined,
      developingEventShowDistrictHeat: eventShowDistrictHeatRef.current,
      developingEventAutoDissolveHeatmap: eventAutoDissolveHeatmapRef.current,
      hoveredEventStepId: hoveredEventStepIdRef.current,
      selectedEventStepId: selectedEventStepRef.current,
      showExploredLayer: showExploredLayerRef.current,
      exploredDistrictSlugs: exploredDistrictSlugsRef.current,
      alertFeatures: alertGeoJsonRef.current?.features as unknown as
        | MapLayerContext['alertFeatures']
        | undefined,
      };
    },
    []
  );

  const getDataSnapshot = useCallback(
    (): MapDataSnapshot => ({
      districts: enrichedGeoJsonRef.current,
      countryBorder: countryBorderGeoJsonRef.current,
      exteriorVeil: exteriorVeilGeoJsonRef.current,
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
    // Mutual exclusion with Food/Travel/Alerts overlay blooms
    setActiveOverlayBloomState(null);
    setHoveredOverlayBloomState(null);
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

  const handleOpenOverlayBloom = useCallback(
    (overlay: PinBloomOverlayKind, id: string) => {
      const scopeKey = overlayBloomScopeKeyRef.current;
      // Mutual exclusion with News bloom (including co-rendered Travel alerts)
      setActiveBloomState(null);
      setHoveredBloomState(null);
      setHoveredOverlayBloomState(null);
      setActiveOverlayBloomState((prev) =>
        prev &&
        prev.overlay === overlay &&
        prev.id === id &&
        prev.scopeKey === scopeKey
          ? null
          : { overlay, id, scopeKey }
      );
    },
    []
  );

  const handleCloseOverlayBloom = useCallback(() => {
    setActiveOverlayBloomState(null);
    setHoveredOverlayBloomState(null);
  }, []);

  const handleHoverOverlayBloom = useCallback(
    (overlay: PinBloomOverlayKind, id: string | null) => {
      if (!id) {
        setHoveredOverlayBloomState(null);
        return;
      }
      setHoveredOverlayBloomState({
        overlay,
        id,
        scopeKey: overlayBloomScopeKeyRef.current,
      });
    },
    []
  );

  const handleBloomGroupsUpdated = useCallback(() => {
    const nextGroups = new Map(newsBloomGroupsRef.current);
    setNewsBloomGroups(nextGroups);
    setActiveBloomState((prev) => (prev && !nextGroups.has(prev.id) ? null : prev));
    setHoveredBloomState((prev) => (prev && !nextGroups.has(prev.id) ? null : prev));
  }, []);

  const handleFoodBloomGroupsUpdated = useCallback(() => {
    const nextGroups = new Map(foodBloomGroupsRef.current);
    setFoodBloomGroups(nextGroups);
    setActiveOverlayBloomState((prev) =>
      prev && prev.overlay === 'food' && !nextGroups.has(prev.id) ? null : prev
    );
    setHoveredOverlayBloomState((prev) =>
      prev && prev.overlay === 'food' && !nextGroups.has(prev.id) ? null : prev
    );
  }, []);

  const handleTravelBloomGroupsUpdated = useCallback(() => {
    const nextGroups = new Map(travelBloomGroupsRef.current);
    setTravelBloomGroups(nextGroups);
    setActiveOverlayBloomState((prev) =>
      prev && prev.overlay === 'travel' && !nextGroups.has(prev.id) ? null : prev
    );
    setHoveredOverlayBloomState((prev) =>
      prev && prev.overlay === 'travel' && !nextGroups.has(prev.id) ? null : prev
    );
  }, []);

  const handleAlertBloomGroupsUpdated = useCallback(() => {
    const nextGroups = new Map(alertBloomGroupsRef.current);
    setAlertBloomGroups(nextGroups);
    setActiveOverlayBloomState((prev) =>
      prev && prev.overlay === 'alerts' && !nextGroups.has(prev.id) ? null : prev
    );
    setHoveredOverlayBloomState((prev) =>
      prev && prev.overlay === 'alerts' && !nextGroups.has(prev.id) ? null : prev
    );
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
    activeOverlayBloomRef,
    onOpenOverlayBloom: handleOpenOverlayBloom,
    onCloseOverlayBloom: handleCloseOverlayBloom,
    onHoverOverlayBloom: handleHoverOverlayBloom,
    hoveredAlertIdRef,
    selectedAlertIdRef,
    foodMemberRepMapRef,
    travelMemberRepMapRef,
    newsMemberRepMapRef,
    alertMemberRepMapRef,
    alertGeoJsonRef,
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
    foodBloomGroupsRef,
    foodMemberRepMapRef,
    onFoodBloomGroupsUpdated: handleFoodBloomGroupsUpdated,
    selectedFoodIdRef,
  });

  useTravelPinsSync({
    map: mapInstance,
    containerRef,
    travelGeoJsonRef,
    travelBloomGroupsRef,
    travelMemberRepMapRef,
    onTravelBloomGroupsUpdated: handleTravelBloomGroupsUpdated,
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
    newsMemberRepMapRef,
    selectedNewsIdRef,
    districtsReady,
  });

  useAlertsSync({
    map: mapInstance,
    containerRef,
    enrichedGeoJsonRef,
    districtCentroidsGeoJsonRef,
    alertGeoJsonRef,
    alertBloomGroupsRef,
    alertMemberRepMapRef,
    onAlertBloomGroupsUpdated: handleAlertBloomGroupsUpdated,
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
    districtsReady,
  });

  useWeatherSync({
    map: mapInstance,
    districtsReady,
    weatherSnapshotsRef,
  });

  // Sync WebGL Soft Dim + active-node exclusion whenever any bloom selection changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getStyle()) return;
    syncMapLayerState(map, getLayerContext());
  }, [activeBloomId, activeOverlayBloomOverlay, activeOverlayBloomId, getLayerContext]);

  // Drop any bloom state from a previous scope so it cannot resurrect on a lens/filter round-trip
  const [prevBloomScopeKey, setPrevBloomScopeKey] = useState(bloomScopeKey);
  if (prevBloomScopeKey !== bloomScopeKey) {
    setPrevBloomScopeKey(bloomScopeKey);
    setActiveBloomState(null);
    setHoveredBloomState(null);
  }
  const [prevOverlayBloomScopeKey, setPrevOverlayBloomScopeKey] = useState(overlayBloomScopeKey);
  if (prevOverlayBloomScopeKey !== overlayBloomScopeKey) {
    setPrevOverlayBloomScopeKey(overlayBloomScopeKey);
    setActiveOverlayBloomState(null);
    setHoveredOverlayBloomState(null);
  }

  // Close an open bloom when an unrelated item is selected externally (Search / List / AlertBell)
  const prevExternalSelectionRef = useRef<{
    food: string | null;
    travel: string | null;
    news: string | null;
    alerts: string | null;
  }>({ food: null, travel: null, news: null, alerts: null });
  useEffect(() => {
    const prev = prevExternalSelectionRef.current;
    const next = {
      food: selectedFoodPinId,
      travel: selectedTravelPinId,
      news: selectedNewsPinId,
      alerts: selectedAlertId,
    };
    prevExternalSelectionRef.current = next;
    const changedTo = (key: keyof typeof next) =>
      next[key] !== null && next[key] !== prev[key];
    const anyChanged = changedTo('food') || changedTo('travel') || changedTo('news') || changedTo('alerts');
    if (!anyChanged) return;

    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

    const newsBloomId = activeBloomIdRef.current;
    if (newsBloomId) {
      const members = newsBloomGroupsRef.current.get(newsBloomId)?.memberIds ?? [];
      const keepOpen =
        !isMobile &&
        changedTo('news') &&
        !changedTo('food') &&
        !changedTo('travel') &&
        !changedTo('alerts') &&
        next.news !== null &&
        members.includes(next.news);
      if (!keepOpen) {
        setActiveBloomState(null);
        setHoveredBloomState(null);
      }
    }

    const overlayBloom = activeOverlayBloomRef.current;
    if (overlayBloom) {
      const groupsByOverlay = {
        food: foodBloomGroupsRef,
        travel: travelBloomGroupsRef,
        alerts: alertBloomGroupsRef,
      } as const;
      const members =
        groupsByOverlay[overlayBloom.overlay].current.get(overlayBloom.id)?.memberIds ?? [];
      const own = next[overlayBloom.overlay];
      const othersChanged = (['food', 'travel', 'news', 'alerts'] as const).some(
        (key) => key !== overlayBloom.overlay && changedTo(key)
      );
      const keepOpen =
        !isMobile &&
        !othersChanged &&
        changedTo(overlayBloom.overlay) &&
        own !== null &&
        members.includes(own);
      if (!keepOpen) {
        setActiveOverlayBloomState(null);
        setHoveredOverlayBloomState(null);
      }
    }
  }, [selectedFoodPinId, selectedTravelPinId, selectedNewsPinId, selectedAlertId]);

  // Auto-dismiss blooms when zooming out into Supercluster range
  useEffect(() => {
    if (!mapInstance) return;
    const initialZoom = mapInstance.getZoom();
    let newsWaterMark = initialZoom;
    let foodTravelWaterMark = initialZoom;
    let alertsWaterMark = initialZoom;
    const handleZoom = () => {
      const zoom = mapInstance.getZoom();
      newsWaterMark = advanceZoomWaterMark(newsWaterMark, zoom);
      if (shouldDismissBloomOnZoom(newsWaterMark, zoom, 10.05)) {
        setActiveBloomState(null);
        setHoveredBloomState(null);
        newsWaterMark = zoom;
      }
      foodTravelWaterMark = advanceZoomWaterMark(foodTravelWaterMark, zoom);
      if (shouldDismissBloomOnZoom(foodTravelWaterMark, zoom, 11.05)) {
        setActiveOverlayBloomState((prev) =>
          prev && (prev.overlay === 'food' || prev.overlay === 'travel') ? null : prev
        );
        setHoveredOverlayBloomState((prev) =>
          prev && (prev.overlay === 'food' || prev.overlay === 'travel') ? null : prev
        );
        foodTravelWaterMark = zoom;
      }
      alertsWaterMark = advanceZoomWaterMark(alertsWaterMark, zoom);
      if (shouldDismissBloomOnZoom(alertsWaterMark, zoom, 9.05)) {
        setActiveOverlayBloomState((prev) =>
          prev && prev.overlay === 'alerts' ? null : prev
        );
        setHoveredOverlayBloomState((prev) =>
          prev && prev.overlay === 'alerts' ? null : prev
        );
        alertsWaterMark = zoom;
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

  const activeOverlayBloomModel = useMemo<PinBloomModel | null>(() => {
    if (!activeOverlayBloom) return null;
    if (activeOverlayBloom.overlay === 'food') {
      const grp = foodBloomGroups.get(activeOverlayBloom.id);
      return grp ? foodGroupToBloomModel(grp) : null;
    }
    if (activeOverlayBloom.overlay === 'travel') {
      const grp = travelBloomGroups.get(activeOverlayBloom.id);
      return grp ? travelGroupToBloomModel(grp) : null;
    }
    const grp = alertBloomGroups.get(activeOverlayBloom.id);
    return grp ? alertGroupToBloomModel(grp) : null;
  }, [activeOverlayBloom, foodBloomGroups, travelBloomGroups, alertBloomGroups]);

  const hoveredOverlayBloomModel = useMemo<PinBloomModel | null>(() => {
    if (!hoveredOverlayBloom) return null;
    if (hoveredOverlayBloom.overlay === 'food') {
      const grp = foodBloomGroups.get(hoveredOverlayBloom.id);
      return grp ? foodGroupToBloomModel(grp) : null;
    }
    if (hoveredOverlayBloom.overlay === 'travel') {
      const grp = travelBloomGroups.get(hoveredOverlayBloom.id);
      return grp ? travelGroupToBloomModel(grp) : null;
    }
    const grp = alertBloomGroups.get(hoveredOverlayBloom.id);
    return grp ? alertGroupToBloomModel(grp) : null;
  }, [hoveredOverlayBloom, foodBloomGroups, travelBloomGroups, alertBloomGroups]);

  const selectedOverlayItemId = useMemo(() => {
    if (!activeOverlayBloom) return null;
    if (activeOverlayBloom.overlay === 'food') return selectedFoodPinId;
    if (activeOverlayBloom.overlay === 'travel') return selectedTravelPinId;
    return selectedAlertId;
  }, [activeOverlayBloom, selectedFoodPinId, selectedTravelPinId, selectedAlertId]);

  const handleSelectOverlayBloomItem = useCallback(
    (item: PinBloomBadgeItem, model: PinBloomModel) => {
      if (model.overlay === 'food') {
        const coords =
          foodBloomGroupsRef.current
            .get(model.id)
            ?.items.find((entry) => entry.id === item.id)?.coordinates ??
          model.coordinates;
        openFoodPin(item.id, coords);
        return;
      }
      if (model.overlay === 'travel') {
        const coords =
          travelBloomGroupsRef.current
            .get(model.id)
            ?.items.find((entry) => entry.id === item.id)?.coordinates ??
          model.coordinates;
        openTravelPin(item.id, coords);
        return;
      }
      const alertItem = alertBloomGroupsRef.current
        .get(model.id)
        ?.items.find((entry) => entry.id === item.id);
      // National alerts have no meaningful point; never fly the camera to a placeholder.
      const coords =
        alertItem?.precision === 'National'
          ? null
          : (alertItem?.coordinates ?? model.coordinates);
      openAlertDetail(item.id, coords);
    },
    [openFoodPin, openTravelPin, openAlertDetail]
  );

  const handleSelectOverlayBloomCategory = useCallback(
    (cat: PinBloomCategorySlice, model: PinBloomModel) => {
      const isBn = currentLanguageRef.current === 'bn';
      const baseLabel = isBn ? model.labelBn : model.labelEn;
      const catLabel = isBn ? cat.labelBn : cat.labelEn;
      const scopeLabel = baseLabel ? `${baseLabel} · ${catLabel}` : catLabel;
      if (model.overlay === 'food') {
        openColocatedFood(cat.memberIds, scopeLabel);
      } else if (model.overlay === 'travel') {
        openColocatedTravel(cat.memberIds, scopeLabel);
      } else {
        setAlertCategories([cat.key as AlertCategory]);
      }
      handleCloseOverlayBloom();
    },
    [
      openColocatedFood,
      openColocatedTravel,
      setAlertCategories,
      handleCloseOverlayBloom,
    ]
  );

  const handleSelectAllOverlayBloom = useCallback(
    (model: PinBloomModel) => {
      const isBn = currentLanguageRef.current === 'bn';
      const label = isBn ? model.labelBn : model.labelEn;
      if (model.overlay === 'food') {
        openColocatedFood(model.memberIds, label);
      } else if (model.overlay === 'travel') {
        openColocatedTravel(model.memberIds, label);
      } else {
        const group = alertBloomGroupsRef.current.get(model.id);
        const districtId = group?.districtId ?? null;
        const slug = districtId ? districtPcodeToSlug(districtId) : null;
        if (slug) {
          selectDistrict(slug, 'alert');
        } else {
          const firstId = group?.memberIds[0] ?? model.items[0]?.id;
          if (firstId) {
            openAlertDetail(firstId, null);
          }
        }
      }
      handleCloseOverlayBloom();
    },
    [
      openColocatedFood,
      openColocatedTravel,
      selectDistrict,
      openAlertDetail,
      handleCloseOverlayBloom,
    ]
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
      openColocatedNews(slug, group.memberIds, isTravel, {
        initialCategory: beat.category,
        scopeLabel,
        scopeKind:
          group.kind === 'dc_orbital'
            ? 'dc_office'
            : group.kind === 'mini_orbital'
              ? 'mini_orbit'
              : 'street_stack',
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

    const attribMql =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(max-width: 767px)')
        : null;
    let attributionControl: AttributionControl | null = null;
    const syncAttributionControl = (isMobileViewport: boolean) => {
      if (attributionControl) {
        map.removeControl(attributionControl);
      }
      attributionControl = new AttributionControl({ compact: isMobileViewport });
      map.addControl(
        attributionControl,
        isMobileViewport ? 'top-right' : 'bottom-right'
      );
    };
    const handleAttribViewportChange = (e: MediaQueryListEvent) => {
      if (!disposed) {
        syncAttributionControl(e.matches);
      }
    };
    syncAttributionControl(
      attribMql
        ? attribMql.matches
        : typeof window !== 'undefined' && window.innerWidth < 768
    );
    attribMql?.addEventListener('change', handleAttribViewportChange);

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
    // Not on `idle`: re-syncing there repaints the map, which goes idle again, for ever.
    map.on('style.load', ensureInstalled);

    // District boundaries and summaries are asked for at once, not after the basemap has drawn
    let disposed = false;
    let boundariesShown = false;

    // Needs both the data and the style's sources, which arrive in either order
    const showBoundaries = () => {
      const districts = enrichedGeoJsonRef.current;
      const distSrc = map.getSource('bangladesh-districts') as GeoJSONSource | undefined;
      if (disposed || boundariesShown || !districts || !distSrc) return;
      boundariesShown = true;

      distSrc.setData(districts);
      const borderSrc = map.getSource('bangladesh-country-border') as GeoJSONSource | undefined;
      borderSrc?.setData(countryBorderGeoJsonRef.current!);
      const veilSrc = map.getSource(EXTERIOR_VEIL_SOURCE_ID) as GeoJSONSource | undefined;
      veilSrc?.setData(exteriorVeilGeoJsonRef.current!);
      const centSrc = map.getSource('district-centroids') as GeoJSONSource | undefined;
      centSrc?.setData(districtCentroidsGeoJsonRef.current!);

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
    };

    const loadBoundaries = async () => {
      try {
        const [shared, summaries] = await Promise.all([
          loadDistrictGeo(),
          // Without summaries the map still draws; only its counts are empty
          getAllDistrictSummaries().catch(() => []),
        ]);
        if (disposed) return;
        for (const s of summaries) {
          summariesRef.current.set(s.districtCode, s);
        }

        // Ids and colours are written onto the features, so the map works on its own copy
        const geojson: GeoJSON.FeatureCollection = {
          ...shared,
          features: shared.features.map((f, i) => ({
            ...f,
            id: f.properties?.district_code || i,
            properties: { ...f.properties },
          })),
        };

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
        exteriorVeilGeoJsonRef.current = buildExteriorVeilCollection(countryBorder, geojson);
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

        showBoundaries();
      } catch (err) {
        console.error('[Aparajeyo MapLibre] Failed to load initial district data:', err);
        if (!disposed) setBoundariesFailed(true);
      }
    };

    retryBoundariesRef.current = () => {
      setBoundariesFailed(false);
      void loadBoundaries();
    };
    void loadBoundaries();
    map.on('style.load', showBoundaries);

    return () => {
      disposed = true;
      attribMql?.removeEventListener('change', handleAttribViewportChange);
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
      <PinBloomOverlay
        map={mapInstance}
        theme={theme}
        language={language}
        activeModel={activeOverlayBloomModel}
        hoveredModel={hoveredOverlayBloomModel}
        selectedItemId={selectedOverlayItemId}
        onClose={handleCloseOverlayBloom}
        onSelectItem={handleSelectOverlayBloomItem}
        onSelectCategory={handleSelectOverlayBloomCategory}
        onSelectAll={handleSelectAllOverlayBloom}
      />
      <CrisisMapOverlay map={mapInstance} containerRef={containerRef} />
      {boundariesFailed && (
        <div
          role="status"
          data-testid="district-borders-error"
          className="hud-island pointer-events-auto fixed left-1/2 top-[calc(env(safe-area-inset-top,0px)+124px)] z-[31] flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-1 py-0 pl-3 pr-1 text-xs font-medium text-[var(--hud-text)]"
        >
          <span>{t('map.bordersFailed', language)}</span>
          <button
            type="button"
            data-testid="district-borders-retry"
            onClick={() => retryBoundariesRef.current()}
            className="min-h-11 shrink-0 cursor-pointer rounded-md px-2 font-semibold text-[var(--map-brand)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
          >
            {t('drawer.retry', language)}
          </button>
        </div>
      )}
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
