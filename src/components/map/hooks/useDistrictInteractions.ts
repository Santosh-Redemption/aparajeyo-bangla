'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { GeoJSONSource, Map as MapLibreMap, MapLayerMouseEvent } from 'maplibre-gl';
import {
  FOOD_OVERLAY_SPEC,
  SUGGESTED_CATEGORY_STYLE,
  getFoodDisplayName,
  type FoodCategory,
} from '@/features/food';
import {
  TRAVEL_OVERLAY_SPEC,
  getTravelDisplayName,
  type TravelCategory,
} from '@/features/travel';
import {
  ALERT_CATEGORY_STYLE,
  ALERT_OVERLAY_SPEC,
  ALERT_SEVERITY_STYLE,
  NEWS_CATEGORY_STYLE,
  NEWS_LOCATION_PRECISION_META,
  NEWS_OVERLAY_SPEC,
  getNewsTimeWindow,
  type AlertCategory,
  type AlertOverlayFeatureCollection,
  type AlertLocationPrecision,
  type AlertSeverity,
  type LocationPrecision,
  type NewsCategory as ContractNewsCategory,
} from '@/features/news';
import { formatCompactNumber, formatDecimal, formatNumber, t } from '@/i18n/map';
import { getDataStatus } from '@/config/dataStatus';
import { USER_MOVE } from '@/hooks/useMapUrlSync';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { DISTRICT_OFFICE_NAMES_BN } from '@/lib/districtOfficeCoords';
import { computeV2MapPadding } from '@/components/map/sheetPadding';
import { resolveV2PanelCamera } from '@/lib/mapPadding';
import { parseV2UrlState } from '@/lib/mapUrlState';
import { TRAVEL_CATEGORY_COLOR, getTravelCategoryLabel } from '@/lib/travelMeta';
import { moveCamera } from '@/lib/moveCamera';
import { useMapStore } from '@/store/useMapStore';
import { useProgressionStore } from '@/store/useProgressionStore';
import type { Language } from '@/types';
import { useRegisterFitDistrictBounds } from '../MapContext';
import {
  DEVELOPING_EVENT_PINS_SOURCE_ID,
  computeFeatureBounds,
  getAffectedDistrictSlugs,
  getDevelopingEventAccentColor,
  type MapLayerContext,
} from '../layers';
import { syncMapLayerState } from '../installMapLayers';
import { ALERT_SEVERITY_META_V3, ALERT_SEVERITY_PIN_FILL } from '../alertIcons';
import {
  countEventUpdatesByDistrictSlug,
  getLocalizedEventSteps,
  shouldUseCrisisClusterMode,
} from '../crisisLayout';
import type { PinBloomOverlayKind } from '../PinBloomOverlay';
import {
  renderAlertClusterTooltip,
  renderAlertPinTooltip,
  renderDevelopingEventStepTooltip,
  renderDistrictTooltip,
  renderFoodClusterTooltip,
  renderFoodPinTooltip,
  renderNewsClusterTooltip,
  renderNewsPinTooltip,
  renderOverlayGroupTooltip,
  renderTravelClusterTooltip,
  renderTravelPinTooltip,
  renderWeatherDistrictTooltip,
  showClampedTooltip,
} from '../tooltip';
import type { ActiveDistrictWeatherSnapshot } from './useWeatherSync';

export const NEWS_HIT_BBOX_PAD_PX = 10;

export function buildHitQueryBbox(
  point: { x: number; y: number },
  pad: number
): [[number, number], [number, number]] {
  return [
    [point.x - pad, point.y - pad],
    [point.x + pad, point.y + pad],
  ];
}

export function resolveAlertClickCoordinates(
  precision: unknown,
  geometryType: string,
  coordinates: unknown,
  fallbackLngLat: [number, number]
): [number, number] | null {
  if (precision === 'National') return null;
  if (
    geometryType === 'Point' &&
    Array.isArray(coordinates) &&
    coordinates.length >= 2 &&
    typeof coordinates[0] === 'number' &&
    Number.isFinite(coordinates[0]) &&
    typeof coordinates[1] === 'number' &&
    Number.isFinite(coordinates[1])
  ) {
    return [coordinates[0], coordinates[1]];
  }
  return fallbackLngLat;
}

export function resolveAlertSeverityLabel(sev: AlertSeverity, lang: Language): string {
  const meta = Object.prototype.hasOwnProperty.call(ALERT_SEVERITY_STYLE, sev)
    ? ALERT_SEVERITY_STYLE[sev]
    : ALERT_SEVERITY_STYLE.moderate;
  return lang === 'bn' ? meta.label_bn : meta.label_en;
}

export interface UseDistrictInteractionsParams {
  map: MapLibreMap | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  tooltipRef: React.RefObject<HTMLDivElement | null>;
  enrichedGeoJsonRef: React.MutableRefObject<GeoJSON.FeatureCollection | null>;
  hoveredDistrictRef: React.MutableRefObject<string | null>;
  hoveredFoodIdRef: React.MutableRefObject<string | null>;
  selectedFoodIdRef: React.MutableRefObject<string | null>;
  hoveredTravelIdRef: React.MutableRefObject<string | null>;
  selectedTravelIdRef: React.MutableRefObject<string | null>;
  hoveredNewsIdRef: React.MutableRefObject<string | null>;
  selectedNewsIdRef: React.MutableRefObject<string | null>;
  activeBloomIdRef?: React.MutableRefObject<string | null>;
  onOpenBloom?: (id: string) => void;
  onCloseBloom?: () => void;
  onHoverBloom?: (id: string | null) => void;
  activeOverlayBloomRef?: React.MutableRefObject<{
    overlay: PinBloomOverlayKind;
    id: string;
  } | null>;
  onOpenOverlayBloom?: (overlay: PinBloomOverlayKind, id: string) => void;
  onCloseOverlayBloom?: () => void;
  onHoverOverlayBloom?: (overlay: PinBloomOverlayKind, id: string | null) => void;
  hoveredAlertIdRef: React.MutableRefObject<string | null>;
  selectedAlertIdRef: React.MutableRefObject<string | null>;
  /** Member-ID -> representative-ID maps so selected IDs resolve to the plotted feature-state ID. */
  foodMemberRepMapRef?: React.MutableRefObject<Map<string, string>>;
  travelMemberRepMapRef?: React.MutableRefObject<Map<string, string>>;
  newsMemberRepMapRef?: React.MutableRefObject<Map<string, string>>;
  alertMemberRepMapRef?: React.MutableRefObject<Map<string, string>>;
  alertGeoJsonRef?: React.MutableRefObject<AlertOverlayFeatureCollection | null>;
  hoveredEventStepIdRef: React.MutableRefObject<string | null>;
  weatherSnapshotsRef?: React.MutableRefObject<Map<string, ActiveDistrictWeatherSnapshot>>;
}

/**
 * Manages pointer/touch hover tooltips, map click routing (food pins/clusters,
 * then news pins/clusters, then districts-hit), district fly-to camera framing,
 * and layer visibility/language syncing.
 */
export function useDistrictInteractions({
  map,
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
  onOpenBloom,
  onCloseBloom,
  onHoverBloom,
  activeOverlayBloomRef,
  onOpenOverlayBloom,
  onCloseOverlayBloom,
  onHoverOverlayBloom,
  hoveredAlertIdRef,
  selectedAlertIdRef,
  foodMemberRepMapRef,
  travelMemberRepMapRef,
  newsMemberRepMapRef,
  alertMemberRepMapRef,
  alertGeoJsonRef,
  hoveredEventStepIdRef,
  weatherSnapshotsRef,
}: UseDistrictInteractionsParams) {
  const theme = useMapStore((s) => s.theme);
  const language = useMapStore((s) => s.language);
  const lens = useMapStore((s) => s.lens);
  const previewLens = useMapStore((s) => s.previewLens);
  const effectiveLens = previewLens ?? lens;
  const overlays = useMapStore((s) => s.overlays);
  const weatherMetric = useMapStore((s) => s.weatherMetric);
  const selectedDistrictCode = useMapStore((s) => s.selectedDistrictCode);
  const panelOpen = useMapStore((s) => s.panel.open);
  const newsDate = useMapStore((s) => s.newsDate);
  const newsScrubberMinute = useMapStore((s) => s.newsScrubberMinute);
  const newsCategories = useMapStore((s) => s.newsCategories);
  const travelShowNewsAlerts = useMapStore((s) => s.travelShowNewsAlerts);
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
  const registerFitDistrictBounds = useRegisterFitDistrictBounds();

  const newsTimeWindow = useMemo(
    () => getNewsTimeWindow(newsDate, newsScrubberMinute),
    [newsDate, newsScrubberMinute]
  );

  const selectDistrict = useMapStore((s) => s.selectDistrict);
  const setHoveredDistrict = useMapStore((s) => s.setHoveredDistrict);
  const openFoodPin = useMapStore((s) => s.openFoodPin);
  const setHoveredFoodPinId = useMapStore((s) => s.setHoveredFoodPinId);
  const openTravelPin = useMapStore((s) => s.openTravelPin);
  const setHoveredTravelPinId = useMapStore((s) => s.setHoveredTravelPinId);
  const openCoRenderedTravelAlertPin = useMapStore((s) => s.openCoRenderedTravelAlertPin);
  const openColocatedNews = useMapStore((s) => s.openColocatedNews);
  const openNewsPin = useMapStore((s) => s.openNewsPin);
  const setHoveredNewsPinId = useMapStore((s) => s.setHoveredNewsPinId);
  const openAlertDetail = useMapStore((s) => s.openAlertDetail);
  const setHoveredAlertPinId = useMapStore((s) => s.setHoveredAlertPinId);
  const selectEventStep = useMapStore((s) => s.selectEventStep);
  const setEventLocationFilter = useMapStore((s) => s.setEventLocationFilter);

  const isCrisisClustered = useMemo(
    () =>
      activeDevelopingEventId !== null &&
      shouldUseCrisisClusterMode(
        activeDevelopingEventDetail,
        selectedEventBstDate,
        eventMapView
      ),
    [activeDevelopingEventId, activeDevelopingEventDetail, selectedEventBstDate, eventMapView]
  );

  const crisisAffectedDistrictSlugs = useMemo(() => {
    if (!isCrisisClustered) return new Set<string>();
    const slugs = new Set<string>();
    for (const step of getLocalizedEventSteps(
      activeDevelopingEventDetail,
      selectedEventBstDate
    )) {
      if (step.districtSlug) slugs.add(step.districtSlug);
    }
    return slugs;
  }, [isCrisisClustered, activeDevelopingEventDetail, selectedEventBstDate]);

  const themeRef = useRef(theme);
  const languageRef = useRef(language);
  const lensRef = useRef(effectiveLens);
  const overlaysRef = useRef(overlays);
  const weatherMetricRef = useRef(weatherMetric);
  const activeDevelopingEventIdRef = useRef(activeDevelopingEventId);
  const crisisClusteredRef = useRef(isCrisisClustered);
  const crisisAffectedDistrictSlugsRef = useRef(crisisAffectedDistrictSlugs);
  const travelShowNewsAlertsRef = useRef(travelShowNewsAlerts);
  const onOpenBloomRef = useRef(onOpenBloom);
  const onCloseBloomRef = useRef(onCloseBloom);
  const onHoverBloomRef = useRef(onHoverBloom);
  const onOpenOverlayBloomRef = useRef(onOpenOverlayBloom);
  const onCloseOverlayBloomRef = useRef(onCloseOverlayBloom);
  const onHoverOverlayBloomRef = useRef(onHoverOverlayBloom);

  useLayoutEffect(() => {
    themeRef.current = theme;
    languageRef.current = language;
    lensRef.current = effectiveLens;
    overlaysRef.current = overlays;
    weatherMetricRef.current = weatherMetric;
    activeDevelopingEventIdRef.current = activeDevelopingEventId;
    crisisClusteredRef.current = isCrisisClustered;
    crisisAffectedDistrictSlugsRef.current = crisisAffectedDistrictSlugs;
    travelShowNewsAlertsRef.current = travelShowNewsAlerts;
    onOpenBloomRef.current = onOpenBloom;
    onCloseBloomRef.current = onCloseBloom;
    onHoverBloomRef.current = onHoverBloom;
    onOpenOverlayBloomRef.current = onOpenOverlayBloom;
    onCloseOverlayBloomRef.current = onCloseOverlayBloom;
    onHoverOverlayBloomRef.current = onHoverOverlayBloom;
  }, [
    theme,
    language,
    effectiveLens,
    overlays,
    weatherMetric,
    activeDevelopingEventId,
    isCrisisClustered,
    crisisAffectedDistrictSlugs,
    travelShowNewsAlerts,
    onOpenBloom,
    onCloseBloom,
    onHoverBloom,
    onOpenOverlayBloom,
    onCloseOverlayBloom,
    onHoverOverlayBloom,
  ]);

  const flyToDistrict = useCallback(
    (code: string) => {
      if (!map || !enrichedGeoJsonRef.current) return;

      const feat = enrichedGeoJsonRef.current.features.find(
        (f) => f.properties?.district_code === code
      );
      if (!feat) return;

      const bounds = computeFeatureBounds(feat);
      if (bounds.isEmpty()) return;

      const center = bounds.getCenter();
      const containerWidth =
        containerRef.current?.clientWidth ||
        (typeof window !== 'undefined' ? window.innerWidth : 1000);
      const containerHeight =
        containerRef.current?.clientHeight ||
        (typeof window !== 'undefined' ? window.innerHeight : 800);

      const { panelOpen: covered, detent, districtOpen } = resolveV2PanelCamera(useMapStore.getState());
      const padding = computeV2MapPadding({
        panelOpen: covered,
        viewportWidth: containerWidth,
        viewportHeight: containerHeight,
        detent,
        districtOpen,
      });

      moveCamera(map, {
        center,
        zoom: 8.8,
        duration: 1100,
        padding,
      });
    },
    [map, containerRef, enrichedGeoJsonRef]
  );

  const fitDistrictBounds = useCallback(
    (code: string) => {
      if (!map || !enrichedGeoJsonRef.current) return;
      const feat = enrichedGeoJsonRef.current.features.find(
        (f) => f.properties?.district_code === code
      );
      if (!feat) return;
      const bounds = computeFeatureBounds(feat);
      if (bounds.isEmpty()) return;

      const containerWidth =
        containerRef.current?.clientWidth ||
        (typeof window !== 'undefined' ? window.innerWidth : 1000);
      const containerHeight =
        containerRef.current?.clientHeight ||
        (typeof window !== 'undefined' ? window.innerHeight : 800);
      const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      const { panelOpen: covered, detent, districtOpen } = resolveV2PanelCamera(useMapStore.getState());
      const padding = computeV2MapPadding({
        panelOpen: covered,
        viewportWidth: containerWidth,
        viewportHeight: containerHeight,
        detent,
        districtOpen,
      });

      // Without `absolutePadding` the fit adds `padding` to the map's own and leaves that unchanged
      map.fitBounds(bounds, {
        padding,
        absolutePadding: true,
        maxZoom: 12,
        duration: reducedMotion ? 0 : 750,
      });
    },
    [map, containerRef, enrichedGeoJsonRef]
  );

  useEffect(() => {
    let frame: number | null = null;
    // Callers change the selection or panel in the same handler. A frame later that state is settled,
    // so the fit aims at the final padding and replaces the moves the change itself started.
    registerFitDistrictBounds((code) => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        fitDistrictBounds(code);
      });
    });
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      registerFitDistrictBounds(null);
    };
  }, [registerFitDistrictBounds, fitDistrictBounds]);

  // Attach map mouse/pointer/touch/click handlers once the MapLibre instance is ready
  useEffect(() => {
    if (!map) return;

    const canvas = map.getCanvas();
    let lastPointerType = 'mouse';
    let hoveredOverlayBloom: { overlay: PinBloomOverlayKind; id: string } | null = null;

    const hideTooltip = () => {
      if (tooltipRef.current) {
        tooltipRef.current.style.display = 'none';
      }
    };

    const setOverlayBloomHover = (
      overlay: PinBloomOverlayKind,
      id: string | null
    ) => {
      if (!id) {
        if (hoveredOverlayBloom) {
          const prevOverlay = hoveredOverlayBloom.overlay;
          hoveredOverlayBloom = null;
          onHoverOverlayBloomRef.current?.(prevOverlay, null);
        }
        return;
      }
      if (
        hoveredOverlayBloom &&
        hoveredOverlayBloom.overlay === overlay &&
        hoveredOverlayBloom.id === id
      ) {
        return;
      }
      hoveredOverlayBloom = { overlay, id };
      onHoverOverlayBloomRef.current?.(overlay, id);
    };

    const clearOverlayBloomHover = () => {
      if (hoveredOverlayBloom) {
        const prevOverlay = hoveredOverlayBloom.overlay;
        hoveredOverlayBloom = null;
        onHoverOverlayBloomRef.current?.(prevOverlay, null);
      }
    };

    const resolveDistrictTitle = (districtId: unknown): string | undefined => {
      const slug = districtPcodeToSlug(String(districtId ?? ''));
      if (slug && Object.prototype.hasOwnProperty.call(DISTRICT_OFFICE_NAMES_BN, slug)) {
        return languageRef.current === 'bn'
          ? DISTRICT_OFFICE_NAMES_BN[slug].bn
          : DISTRICT_OFFICE_NAMES_BN[slug].en;
      }
      return undefined;
    };

    const setFoodHoverState = (pinId: string | null) => {
      const prevId = hoveredFoodIdRef.current;
      if (prevId === pinId) return;
      if (prevId && map.getSource('food-pois')) {
        try {
          map.setFeatureState({ source: 'food-pois', id: prevId }, { hover: false });
        } catch {
          // Ignore if source cleared during zoom/cluster transition
        }
      }
      hoveredFoodIdRef.current = pinId;
      setHoveredFoodPinId(pinId);
      if (pinId && map.getSource('food-pois')) {
        try {
          map.setFeatureState({ source: 'food-pois', id: pinId }, { hover: true });
        } catch {
          // Ignore transient cluster/tile feature state error
        }
      }
    };

    const setTravelHoverState = (pinId: string | null) => {
      const prevId = hoveredTravelIdRef.current;
      if (prevId === pinId) return;
      if (prevId && map.getSource('travel-pois')) {
        try {
          map.setFeatureState({ source: 'travel-pois', id: prevId }, { hover: false });
        } catch {
          // Ignore if source cleared during zoom/cluster transition
        }
      }
      hoveredTravelIdRef.current = pinId;
      setHoveredTravelPinId(pinId);
      if (pinId && map.getSource('travel-pois')) {
        try {
          map.setFeatureState({ source: 'travel-pois', id: pinId }, { hover: true });
        } catch {
          // Ignore transient cluster/tile feature state error
        }
      }
    };

    const setNewsHoverState = (pinId: string | null) => {
      const prevId = hoveredNewsIdRef.current;
      if (prevId === pinId) return;
      if (prevId && map.getSource('news-pins')) {
        try {
          map.setFeatureState({ source: 'news-pins', id: prevId }, { hover: false });
        } catch {
          // Ignore if source cleared during zoom/cluster transition
        }
      }
      hoveredNewsIdRef.current = pinId;
      setHoveredNewsPinId(pinId);
      if (pinId && map.getSource('news-pins')) {
        try {
          map.setFeatureState({ source: 'news-pins', id: pinId }, { hover: true });
        } catch {
          // Ignore transient cluster/tile feature state error
        }
      }
    };

    const setAlertHoverState = (alertId: string | null) => {
      const prevId = hoveredAlertIdRef.current;
      if (prevId === alertId) return;
      if (prevId && map.getSource('alert-pins')) {
        try {
          map.setFeatureState({ source: 'alert-pins', id: prevId }, { hover: false });
        } catch {
          // Ignore transient source transition
        }
      }
      hoveredAlertIdRef.current = alertId;
      setHoveredAlertPinId(alertId);
      if (alertId && map.getSource('alert-pins')) {
        try {
          map.setFeatureState({ source: 'alert-pins', id: alertId }, { hover: true });
        } catch {
          // Ignore transient source transition
        }
      }
    };

    const setEventStepHoverState = (stepClusterId: string | null) => {
      const prevId = hoveredEventStepIdRef.current;
      if (prevId === stepClusterId) return;
      if (prevId && map.getSource(DEVELOPING_EVENT_PINS_SOURCE_ID)) {
        try {
          map.setFeatureState(
            { source: DEVELOPING_EVENT_PINS_SOURCE_ID, id: prevId },
            { hover: false }
          );
        } catch {
          // Ignore transient source transition
        }
      }
      hoveredEventStepIdRef.current = stepClusterId;
      if (stepClusterId && map.getSource(DEVELOPING_EVENT_PINS_SOURCE_ID)) {
        try {
          map.setFeatureState(
            { source: DEVELOPING_EVENT_PINS_SOURCE_ID, id: stepClusterId },
            { hover: true }
          );
        } catch {
          // Ignore transient source transition
        }
      }
    };

    const clearDistrictHover = () => {
      if (hoveredDistrictRef.current !== null) {
        hoveredDistrictRef.current = null;
        setHoveredDistrict(null);
        if (map.getLayer('districts-hover-outline')) {
          map.setFilter('districts-hover-outline', ['==', ['get', 'district_code'], '']);
        }
      }
    };

    const handlePointerDown = (ev: PointerEvent) => {
      lastPointerType = ev.pointerType || 'mouse';
      if (lastPointerType === 'touch') hideTooltip();
    };
    const handlePointerMove = (ev: PointerEvent) => {
      lastPointerType = ev.pointerType || 'mouse';
      if (lastPointerType === 'touch') hideTooltip();
    };
    const handleTouchStart = () => {
      lastPointerType = 'touch';
      hideTooltip();
    };
    const handleMouseLeave = () => {
      canvas.style.cursor = '';
      setFoodHoverState(null);
      setTravelHoverState(null);
      setNewsHoverState(null);
      onHoverBloomRef.current?.(null);
      clearOverlayBloomHover();
      setAlertHoverState(null);
      setEventStepHoverState(null);
      clearDistrictHover();
      hideTooltip();
    };

    /**
     * News hit-test (clusters, DC Office, stacks, mini-hubs & pins). Returns `true` when the
     * pointer is over a News feature and the event was fully handled.
     */
    const handleNewsMouseMove = (e: MapLayerMouseEvent): boolean => {
      if (
        (lensRef.current === 'news' ||
          (lensRef.current === 'travel' && travelShowNewsAlertsRef.current)) &&
        activeDevelopingEventIdRef.current === null
      ) {
        const newsLayers = [
          'news-pins-dc-office-count',
          'news-pins-dc-office',
          'news-pins-mini-orbit-center-count',
          'news-pins-mini-orbit-center',
          'news-pins-street-stack-count',
          'news-pins-street-stack',
          'news-pins-alert-pip',
          'news-pins-exact',
          'news-pins-upazila',
          'news-pins-district',
          'news-clusters',
        ].filter((id) => map.getLayer(id));

        if (newsLayers.length > 0) {
          let newsHits: ReturnType<MapLibreMap['queryRenderedFeatures']> = [];
          try {
            newsHits = map.queryRenderedFeatures(
              buildHitQueryBbox(e.point, NEWS_HIT_BBOX_PAD_PX),
              { layers: newsLayers }
            );
          } catch {
            return true;
          }
          if (newsHits.length > 0) {
            const hit = newsHits[0];
            clearOverlayBloomHover();
            clearDistrictHover();
            canvas.style.cursor = 'pointer';

            const layerId = hit.layer.id;
            const isDcOfficeHit =
              layerId === 'news-pins-dc-office' ||
              layerId === 'news-pins-dc-office-count';
            const isMiniOrbitCenterHit =
              layerId === 'news-pins-mini-orbit-center' ||
              layerId === 'news-pins-mini-orbit-center-count';
            const isStreetStackHit =
              layerId === 'news-pins-street-stack' ||
              layerId === 'news-pins-street-stack-count';

            if (
              layerId === 'news-clusters' ||
              isDcOfficeHit ||
              isMiniOrbitCenterHit ||
              isStreetStackHit
            ) {
              setNewsHoverState(null);
              if (isDcOfficeHit || isMiniOrbitCenterHit || isStreetStackHit) {
                const nodeId = String(hit.properties?.id ?? hit.id ?? '');
                onHoverBloomRef.current?.(nodeId || null);
              } else {
                onHoverBloomRef.current?.(null);
              }
              if (tooltipRef.current) {
                const currentLang = languageRef.current;
                const isBn = currentLang === 'bn';
                if (isDcOfficeHit) {
                  const count = Number(
                    hit.properties?.orbit_total_count ?? hit.properties?.colocated_count ?? 0
                  );
                  const title = isBn
                    ? String(hit.properties?.dc_label_bn || 'জেলা প্রশাসকের কার্যালয়')
                    : String(hit.properties?.dc_label_en || 'DC OFFICE');
                  renderNewsClusterTooltip(tooltipRef.current, {
                    count,
                    language: currentLang,
                    kind: 'dc_office',
                    title,
                  });
                } else if (isStreetStackHit) {
                  const count = Number(hit.properties?.colocated_count ?? 0);
                  const slug = districtPcodeToSlug(String(hit.properties?.district_id ?? ''));
                  const districtName =
                    slug && Object.prototype.hasOwnProperty.call(DISTRICT_OFFICE_NAMES_BN, slug)
                      ? isBn
                        ? DISTRICT_OFFICE_NAMES_BN[slug].bn
                        : DISTRICT_OFFICE_NAMES_BN[slug].en
                      : '';
                  renderNewsClusterTooltip(tooltipRef.current, {
                    count,
                    language: currentLang,
                    kind: 'street_stack',
                    title: districtName || undefined,
                  });
                } else if (isMiniOrbitCenterHit) {
                  const count = Number(
                    hit.properties?.orbit_total_count ?? hit.properties?.colocated_count ?? 0
                  );
                  renderNewsClusterTooltip(tooltipRef.current, {
                    count,
                    language: currentLang,
                    kind: 'mini_orbit',
                  });
                } else {
                  const count = Number(
                    hit.properties?.sumCount ?? hit.properties?.point_count ?? 0
                  );
                  renderNewsClusterTooltip(tooltipRef.current, {
                    count,
                    language: currentLang,
                    kind: 'cluster',
                  });
                }
                showClampedTooltip(tooltipRef.current, e.point);
              }
              return true;
            }

            onHoverBloomRef.current?.(null);
            const pinId = String(hit.properties?.id ?? hit.id ?? '');
            setNewsHoverState(pinId || null);

            if (tooltipRef.current) {
              const currentLang = languageRef.current;
              const headlineEn = (hit.properties?.headline_en as string | undefined) ?? '';
              const headlineBn = (hit.properties?.headline_bn as string | undefined) ?? '';
              const headline =
                currentLang === 'bn' ? headlineBn || headlineEn : headlineEn || headlineBn;
              const category =
                (hit.properties?.category as ContractNewsCategory | undefined) ?? 'other';
              const catMeta = NEWS_CATEGORY_STYLE[category] ?? NEWS_CATEGORY_STYLE.other;
              const categoryLabel = currentLang === 'bn' ? catMeta.label_bn : catMeta.label_en;
              const precision =
                (hit.properties?.location_precision as LocationPrecision | undefined) ?? 'Exact';
              const precMeta =
                NEWS_LOCATION_PRECISION_META[precision] ?? NEWS_LOCATION_PRECISION_META.Exact;
              const precisionLabel =
                currentLang === 'bn' ? precMeta.label_bn : precMeta.label_en;
              const rawScore = Number(hit.properties?.corroboration_index ?? 0);
              const corroborationIndex = Number.isFinite(rawScore) ? Math.round(rawScore) : 0;
              const isTravelAlert = Boolean(hit.properties?.is_travel_alert);

              renderNewsPinTooltip(tooltipRef.current, {
                headline,
                categoryLabel,
                precisionLabel,
                corroborationIndex,
                isTravelAlert,
                language: currentLang,
              });
              showClampedTooltip(tooltipRef.current, e.point);
            }
            return true;
          }
        }
      }
      return false;
    };

    const handleMapMouseMove = (e: MapLayerMouseEvent) => {
      const origEvent = e.originalEvent as (MouseEvent & { pointerType?: string }) | undefined;
      if (lastPointerType === 'touch' || origEvent?.pointerType === 'touch') {
        hideTooltip();
        return;
      }

      // 1. Check active Food POI / stack / mini-orbit / cluster layers first
      if (lensRef.current === 'food') {
        const foodLayers = [
          'food-pois-video-badge',
          'food-pois-pin',
          'food-pois-street-stack-count',
          'food-pois-street-stack',
          'food-pois-mini-orbit-center-count',
          'food-pois-mini-orbit-center',
          'food-clusters',
        ].filter((id) => map.getLayer(id));
        if (foodLayers.length > 0) {
          const queryGeometry: [[number, number], [number, number]] = [
            [e.point.x - 10, e.point.y - 10],
            [e.point.x + 10, e.point.y + 10],
          ];
          const foodHits = map.queryRenderedFeatures(queryGeometry, {
            layers: foodLayers,
          });
          if (foodHits.length > 0) {
            const hit = foodHits[0];
            const layerId = hit.layer.id;
            setNewsHoverState(null);
            onHoverBloomRef.current?.(null);
            setTravelHoverState(null);
            setAlertHoverState(null);
            clearDistrictHover();
            canvas.style.cursor = 'pointer';

            if (layerId === 'food-clusters') {
              setFoodHoverState(null);
              clearOverlayBloomHover();
              const count = Number(hit.properties?.sumCount ?? hit.properties?.point_count ?? 0);
              if (tooltipRef.current) {
                renderFoodClusterTooltip(tooltipRef.current, {
                  count,
                  language: languageRef.current,
                });
                showClampedTooltip(tooltipRef.current, e.point);
              }
              return;
            }

            const isFoodStreetStack =
              layerId === 'food-pois-street-stack' ||
              layerId === 'food-pois-street-stack-count';
            const isFoodMiniOrbit =
              layerId === 'food-pois-mini-orbit-center' ||
              layerId === 'food-pois-mini-orbit-center-count';
            if (isFoodStreetStack || isFoodMiniOrbit) {
              setFoodHoverState(null);
              const nodeId = String(hit.properties?.id ?? hit.id ?? '');
              setOverlayBloomHover('food', nodeId || null);
              if (tooltipRef.current) {
                const count = Number(
                  hit.properties?.orbit_total_count ?? hit.properties?.colocated_count ?? 0
                );
                renderOverlayGroupTooltip(tooltipRef.current, {
                  overlay: 'food',
                  kind: isFoodMiniOrbit ? 'mini_orbit_center' : 'street_stack',
                  count,
                  language: languageRef.current,
                  title: resolveDistrictTitle(hit.properties?.district_id),
                });
                showClampedTooltip(tooltipRef.current, e.point);
              }
              return;
            }

            clearOverlayBloomHover();
            const pinId = String(hit.properties?.id ?? hit.id ?? '');
            setFoodHoverState(pinId || null);

            if (tooltipRef.current) {
              const currentLang = languageRef.current;
              const nameEn = (hit.properties?.name_en as string | undefined) ?? null;
              const nameBn = (hit.properties?.name_bn as string | undefined) ?? null;
              const displayName = getFoodDisplayName(
                { name_en: nameEn, name_bn: nameBn },
                currentLang
              );
              const category = (hit.properties?.category as FoodCategory | undefined) ?? 'other';
              const style = SUGGESTED_CATEGORY_STYLE[category] ?? SUGGESTED_CATEGORY_STYLE.other;
              const categoryLabel = currentLang === 'bn' ? style.label_bn : style.label_en;
              const hasVideo = Boolean(hit.properties?.has_video);
              const rawViewCount = hit.properties?.view_count;
              const viewCount =
                typeof rawViewCount === 'number' && Number.isFinite(rawViewCount)
                  ? rawViewCount
                  : Number(rawViewCount ?? 0);
              const rawRating = hit.properties?.rating;
              const rating =
                typeof rawRating === 'number' && Number.isFinite(rawRating)
                  ? rawRating
                  : null;
              const viewCountLabel = hasVideo
                ? `${formatCompactNumber(viewCount, currentLang)} ${t('food.viewsUnit', currentLang)}`
                : '';
              const ratingLabel =
                rating !== null ? formatDecimal(rating, currentLang, 1) : null;

              renderFoodPinTooltip(tooltipRef.current, {
                displayName,
                categoryLabel,
                categoryColor: style.color,
                hasVideo,
                viewCountLabel,
                ratingLabel,
                language: currentLang,
              });
              showClampedTooltip(tooltipRef.current, e.point);
            }
            return;
          }
        }
      }

      setFoodHoverState(null);

      // News hit-test takes priority over Travel when co-rendered (matches visual z-order)
      const newsHitFirst =
        lensRef.current === 'travel' &&
        travelShowNewsAlertsRef.current &&
        activeDevelopingEventIdRef.current === null;
      if (newsHitFirst && handleNewsMouseMove(e)) {
        setTravelHoverState(null);
        setAlertHoverState(null);
        return;
      }

      // 1b. Check active Travel POI / stack / mini-orbit / cluster layers when Travel lens is active
      if (lensRef.current === 'travel') {
        const travelLayers = [
          'travel-pois-video-badge',
          'travel-pois-pin',
          'travel-pois-street-stack-count',
          'travel-pois-street-stack',
          'travel-pois-mini-orbit-center-count',
          'travel-pois-mini-orbit-center',
          'travel-clusters',
        ].filter((id) => map.getLayer(id));
        if (travelLayers.length > 0) {
          const queryGeometry: [[number, number], [number, number]] = [
            [e.point.x - 10, e.point.y - 10],
            [e.point.x + 10, e.point.y + 10],
          ];
          const travelHits = map.queryRenderedFeatures(queryGeometry, {
            layers: travelLayers,
          });
          if (travelHits.length > 0) {
            const hit = travelHits[0];
            const layerId = hit.layer.id;
            setNewsHoverState(null);
            onHoverBloomRef.current?.(null);
            setAlertHoverState(null);
            clearDistrictHover();
            canvas.style.cursor = 'pointer';

            if (layerId === 'travel-clusters') {
              setTravelHoverState(null);
              clearOverlayBloomHover();
              const count = Number(hit.properties?.sumCount ?? hit.properties?.point_count ?? 0);
              if (tooltipRef.current) {
                renderTravelClusterTooltip(tooltipRef.current, {
                  count,
                  language: languageRef.current,
                });
                showClampedTooltip(tooltipRef.current, e.point);
              }
              return;
            }

            const isTravelStreetStack =
              layerId === 'travel-pois-street-stack' ||
              layerId === 'travel-pois-street-stack-count';
            const isTravelMiniOrbit =
              layerId === 'travel-pois-mini-orbit-center' ||
              layerId === 'travel-pois-mini-orbit-center-count';
            if (isTravelStreetStack || isTravelMiniOrbit) {
              setTravelHoverState(null);
              const nodeId = String(hit.properties?.id ?? hit.id ?? '');
              setOverlayBloomHover('travel', nodeId || null);
              if (tooltipRef.current) {
                const count = Number(
                  hit.properties?.orbit_total_count ?? hit.properties?.colocated_count ?? 0
                );
                renderOverlayGroupTooltip(tooltipRef.current, {
                  overlay: 'travel',
                  kind: isTravelMiniOrbit ? 'mini_orbit_center' : 'street_stack',
                  count,
                  language: languageRef.current,
                  title: resolveDistrictTitle(hit.properties?.district_id),
                });
                showClampedTooltip(tooltipRef.current, e.point);
              }
              return;
            }

            clearOverlayBloomHover();
            const pinId = String(hit.properties?.id ?? hit.id ?? '');
            setTravelHoverState(pinId || null);

            if (tooltipRef.current) {
              const currentLang = languageRef.current;
              const nameEn = (hit.properties?.name_en as string | undefined) ?? null;
              const nameBn = (hit.properties?.name_bn as string | undefined) ?? null;
              const displayName = getTravelDisplayName(
                { name_en: nameEn, name_bn: nameBn },
                currentLang
              );
              const category =
                (hit.properties?.category as TravelCategory | undefined) ?? 'other';
              const categoryLabel = getTravelCategoryLabel(category, currentLang);
              const categoryColor =
                TRAVEL_CATEGORY_COLOR[category] ?? TRAVEL_CATEGORY_COLOR.other;
              const hasVideo = Boolean(hit.properties?.has_video);
              const rawViewCount = hit.properties?.view_count;
              const viewCount =
                typeof rawViewCount === 'number' && Number.isFinite(rawViewCount)
                  ? rawViewCount
                  : Number(rawViewCount ?? 0);
              const rawRating = hit.properties?.rating;
              const rating =
                typeof rawRating === 'number' && Number.isFinite(rawRating)
                  ? rawRating
                  : null;
              const viewCountLabel = hasVideo
                ? `${formatCompactNumber(viewCount, currentLang)} ${t('travel.viewsUnit', currentLang)}`
                : '';
              const ratingLabel =
                rating !== null ? formatDecimal(rating, currentLang, 1) : null;

              renderTravelPinTooltip(tooltipRef.current, {
                displayName,
                categoryLabel,
                categoryColor,
                hasVideo,
                viewCountLabel,
                ratingLabel,
                language: currentLang,
              });
              showClampedTooltip(tooltipRef.current, e.point);
            }
            return;
          }
        }
      }

      setTravelHoverState(null);

      // 2a. Check Event Story Mode numbered step markers first (disables regular news-pins hover)
      if (activeDevelopingEventIdRef.current !== null) {
        const eventLayers = ['developing-event-pins-number', 'developing-event-pins-circle'].filter(
          (id) => map.getLayer(id)
        );
        if (eventLayers.length > 0) {
          const queryGeometry: [[number, number], [number, number]] = [
            [e.point.x - 10, e.point.y - 10],
            [e.point.x + 10, e.point.y + 10],
          ];
          const eventHits = map.queryRenderedFeatures(queryGeometry, { layers: eventLayers });
          if (eventHits.length > 0) {
            const hit = eventHits[0];
            setNewsHoverState(null);
            clearOverlayBloomHover();
            clearDistrictHover();
            canvas.style.cursor = 'pointer';
            const clusterId = String(hit.properties?.cluster_id ?? hit.id ?? '');
            setEventStepHoverState(clusterId || null);

            if (tooltipRef.current) {
              const currentLang = languageRef.current;
              const headlineEn = (hit.properties?.headline_en as string | undefined) ?? '';
              const headlineBn = (hit.properties?.headline_bn as string | undefined) ?? '';
              const headline =
                currentLang === 'bn' ? headlineBn || headlineEn : headlineEn || headlineBn;
              const precision =
                (hit.properties?.location_precision as LocationPrecision | undefined) ?? 'Exact';
              const precMeta =
                NEWS_LOCATION_PRECISION_META[precision] ?? NEWS_LOCATION_PRECISION_META.Exact;
              const precisionLabel =
                currentLang === 'bn' ? precMeta.label_bn : precMeta.label_en;
              const tier = hit.properties?.tier === 'trending' ? 'trending' : 'crisis';
              const accentColor = getDevelopingEventAccentColor(tier, themeRef.current);

              renderDevelopingEventStepTooltip(tooltipRef.current, {
                stepNo: Number(hit.properties?.step_no ?? 1),
                dayNumber: Number(hit.properties?.day_number ?? 1),
                headline,
                precisionLabel,
                corroborationIndex: Math.round(Number(hit.properties?.corroboration_index ?? 0)),
                accentColor,
                language: currentLang,
              });
              showClampedTooltip(tooltipRef.current, e.point);
            }
            return;
          }
        }
      }

      setEventStepHoverState(null);

      if (!newsHitFirst && handleNewsMouseMove(e)) return;

      setNewsHoverState(null);
      onHoverBloomRef.current?.(null);

      // 3. Check active Official Public-Safety Alert clusters, stacks, mini-orbits & pins when Alerts overlay is ON
      if (overlaysRef.current.alerts) {
        const alertLayers = [
          'alert-pins-severity-pip',
          'alert-pins-exact',
          'alert-pins-district',
          'alert-pins-national',
          'alert-pins-street-stack-count',
          'alert-pins-street-stack',
          'alert-pins-mini-orbit-center-count',
          'alert-pins-mini-orbit-center',
          'alert-cluster-pip',
          'alert-cluster-count',
          'alert-clusters',
        ].filter((id) => map.getLayer(id));
        if (alertLayers.length > 0) {
          const queryGeometry: [[number, number], [number, number]] = [
            [e.point.x - 8, e.point.y - 8],
            [e.point.x + 8, e.point.y + 8],
          ];
          const alertHits = map.queryRenderedFeatures(queryGeometry, { layers: alertLayers });
          if (alertHits.length > 0) {
            const hit = alertHits[0];
            const layerId = hit.layer.id;
            clearDistrictHover();
            canvas.style.cursor = 'pointer';

            if (
              layerId === 'alert-clusters' ||
              layerId === 'alert-cluster-count' ||
              layerId === 'alert-cluster-pip'
            ) {
              setAlertHoverState(null);
              clearOverlayBloomHover();
              if (tooltipRef.current) {
                const count = Number(
                  hit.properties?.sumCount ?? hit.properties?.point_count ?? 0
                );
                const hasSevere = Boolean(hit.properties?.hasSevere);
                renderAlertClusterTooltip(tooltipRef.current, {
                  count,
                  hasSevere,
                  language: languageRef.current,
                });
                showClampedTooltip(tooltipRef.current, e.point);
              }
              return;
            }

            const isAlertStreetStack =
              layerId === 'alert-pins-street-stack' ||
              layerId === 'alert-pins-street-stack-count';
            const isAlertMiniOrbit =
              layerId === 'alert-pins-mini-orbit-center' ||
              layerId === 'alert-pins-mini-orbit-center-count';
            if (isAlertStreetStack || isAlertMiniOrbit) {
              setAlertHoverState(null);
              const nodeId = String(hit.properties?.id ?? hit.id ?? '');
              setOverlayBloomHover('alerts', nodeId || null);
              if (tooltipRef.current) {
                const isBn = languageRef.current === 'bn';
                const count = Number(
                  hit.properties?.orbit_total_count ?? hit.properties?.colocated_count ?? 0
                );
                const hasSevere = Boolean(hit.properties?.has_high_severity);
                const isNational =
                  nodeId.startsWith('alert-national:') ||
                  hit.properties?.location_precision === 'National';
                const title = isNational
                  ? isBn
                    ? 'বাংলাদেশ · জাতীয়'
                    : 'Bangladesh · National'
                  : resolveDistrictTitle(hit.properties?.district_id);
                renderOverlayGroupTooltip(tooltipRef.current, {
                  overlay: 'alerts',
                  kind: isAlertMiniOrbit ? 'mini_orbit_center' : 'street_stack',
                  count,
                  hasSevere,
                  language: languageRef.current,
                  title,
                });
                showClampedTooltip(tooltipRef.current, e.point);
              }
              return;
            }

            clearOverlayBloomHover();
            const alertId = String(hit.properties?.id ?? hit.id ?? '');
            setAlertHoverState(alertId || null);

            if (tooltipRef.current) {
              const currentLang = languageRef.current;
              const isBn = currentLang === 'bn';
              const headlineEn = (hit.properties?.headline_en as string | undefined) ?? '';
              const headlineBn = (hit.properties?.headline_bn as string | undefined) ?? '';
              const headline = isBn ? headlineBn || headlineEn : headlineEn || headlineBn;
              const agencyEn = (hit.properties?.agency_en as string | undefined) ?? '';
              const agencyBn = (hit.properties?.agency_bn as string | undefined) ?? '';
              const agency = isBn ? agencyBn || agencyEn : agencyEn || agencyBn;
              const rawSev = hit.properties?.severity as AlertSeverity | undefined;
              const sev: AlertSeverity =
                rawSev && Object.prototype.hasOwnProperty.call(ALERT_SEVERITY_META_V3, rawSev)
                  ? rawSev
                  : 'moderate';
              const sevMeta = ALERT_SEVERITY_META_V3[sev];
              const sevColor = ALERT_SEVERITY_PIN_FILL[themeRef.current][sev];
              const sevLabel = resolveAlertSeverityLabel(sev, currentLang);
              const cat = (hit.properties?.alert_category as AlertCategory | undefined) ?? 'multi_hazard';
              const catMeta = ALERT_CATEGORY_STYLE[cat] ?? ALERT_CATEGORY_STYLE.multi_hazard;
              const prec =
                (hit.properties?.location_precision as AlertLocationPrecision | undefined) ??
                'District-wide';
              const precisionLabel =
                prec === 'National'
                  ? isBn
                    ? 'জাতীয় (সারা দেশ)'
                    : 'National (Nationwide)'
                  : prec === 'Exact'
                    ? isBn
                      ? 'সুনির্দিষ্ট স্থান'
                      : 'Exact location'
                    : isBn
                      ? 'জেলা-ব্যাপী'
                      : 'District-wide';

              renderAlertPinTooltip(tooltipRef.current, {
                headline,
                agency,
                severityLabel: sevLabel,
                severityGlyph: sevMeta.glyph,
                severityColor: sevColor,
                categoryLabel: isBn ? catMeta.label_bn : catMeta.label_en,
                precisionLabel,
                language: currentLang,
              });
              showClampedTooltip(tooltipRef.current, e.point);
            }
            return;
          }
        }
      }

      setAlertHoverState(null);
      clearOverlayBloomHover();

      if (crisisClusteredRef.current) {
        if (map.getLayer('districts-hit')) {
          const hit = map.queryRenderedFeatures(e.point, { layers: ['districts-hit'] })[0];
          const code = (hit?.properties?.district_code as string) ?? '';
          if (code && crisisAffectedDistrictSlugsRef.current.has(code)) {
            canvas.style.cursor = 'pointer';
            if (hoveredDistrictRef.current !== code) {
              hoveredDistrictRef.current = code;
              setHoveredDistrict(code);
              if (map.getLayer('districts-hover-outline')) {
                map.setFilter('districts-hover-outline', ['==', ['get', 'district_code'], code]);
              }
            }
            hideTooltip();
            return;
          }
        }
        canvas.style.cursor = '';
        clearDistrictHover();
        hideTooltip();
        return;
      }

      const interactiveLayers = [
        'districts-hit',
      ].filter((id) => map.getLayer(id));

      if (interactiveLayers.length === 0) {
        canvas.style.cursor = '';
        hideTooltip();
        return;
      }

      const features = map.queryRenderedFeatures(e.point, { layers: interactiveLayers });
      if (features.length > 0) {
        canvas.style.cursor = 'pointer';
        const feat = features[0];
        const code = (feat.properties?.district_code as string) ?? '';

        if (hoveredDistrictRef.current !== code) {
          hoveredDistrictRef.current = code;
          setHoveredDistrict(code);
          if (map.getLayer('districts-hover-outline')) {
            map.setFilter('districts-hover-outline', ['==', ['get', 'district_code'], code]);
          }
        }

        if (tooltipRef.current) {
          const currentLang = languageRef.current;
          const nameEn =
            (feat.properties?.nameEn as string) ?? (feat.properties?.district_name as string) ?? '';
          const nameBn =
            (feat.properties?.nameBn as string) ??
            (feat.properties?.district_name_bn as string) ??
            nameEn;
          const weatherSnap = overlaysRef.current.weather
            ? weatherSnapshotsRef?.current.get(code)
            : undefined;

          if (weatherSnap) {
            renderWeatherDistrictTooltip(tooltipRef.current, {
              nameEn: nameEn || weatherSnap.nameEn,
              nameBn: nameBn || weatherSnap.nameBn,
              bstHour: weatherSnap.bstHour,
              metric: weatherMetricRef.current,
              precipMm: weatherSnap.precipMm,
              precipProb: weatherSnap.precipProb,
              tempC: weatherSnap.tempC,
              apparentC: weatherSnap.apparentC,
              weatherCode: weatherSnap.weatherCode,
              rainLevel24h: weatherSnap.rainLevel24h,
              comfortTier: weatherSnap.comfortTier,
              language: currentLang,
              isDark: themeRef.current === 'dark',
            });
            showClampedTooltip(tooltipRef.current, e.point);
          } else {
            const division = (feat.properties?.division as string) ?? '';
            const alerts = Number(feat.properties?.alertCount ?? 0);
            const news = Number(feat.properties?.newsCount ?? 0);

            renderDistrictTooltip(tooltipRef.current, {
              nameEn,
              nameBn,
              division,
              alerts,
              news,
              language: currentLang,
            });
            showClampedTooltip(tooltipRef.current, e.point);
          }
        }
      } else {
        canvas.style.cursor = '';
        clearDistrictHover();
        hideTooltip();
      }
    };

    /**
     * News click routing (clusters, DC Office, stacks, mini-hubs & pins). Returns `true` when
     * the click hit a News feature and was fully handled.
     */
    const handleNewsClick = (e: MapLayerMouseEvent): boolean => {
      if (
        (lensRef.current === 'news' ||
          (lensRef.current === 'travel' && travelShowNewsAlertsRef.current)) &&
        activeDevelopingEventIdRef.current === null
      ) {
        const newsInteractiveLayers = [
          'news-pins-dc-office-count',
          'news-pins-dc-office',
          'news-pins-mini-orbit-center-count',
          'news-pins-mini-orbit-center',
          'news-pins-street-stack-count',
          'news-pins-street-stack',
          'news-pins-alert-pip',
          'news-pins-exact',
          'news-pins-upazila',
          'news-pins-district',
          'news-clusters',
        ].filter((id) => map.getLayer(id));

        if (newsInteractiveLayers.length > 0) {
          let newsHits: ReturnType<MapLibreMap['queryRenderedFeatures']> = [];
          try {
            newsHits = map.queryRenderedFeatures(
              buildHitQueryBbox(e.point, NEWS_HIT_BBOX_PAD_PX),
              { layers: newsInteractiveLayers }
            );
          } catch {
            return true;
          }
          if (newsHits.length > 0) {
            const hit = newsHits[0];
            const layerId = hit.layer.id;
            if (layerId === 'news-clusters') {
              hideTooltip();
              onCloseBloomRef.current?.();
              onHoverBloomRef.current?.(null);
              onCloseOverlayBloomRef.current?.();
              clearOverlayBloomHover();
              const clusterId = Number(hit.properties?.cluster_id);
              const src = map.getSource('news-pins') as GeoJSONSource | undefined;
              const geomCoords =
                hit.geometry.type === 'Point'
                  ? (hit.geometry.coordinates as [number, number])
                  : ([e.lngLat.lng, e.lngLat.lat] as [number, number]);
              if (src && !Number.isNaN(clusterId)) {
                src
                  .getClusterExpansionZoom(clusterId)
                  .then((zoom) => {
                    map.easeTo({ center: geomCoords, zoom: Math.min(zoom + 0.5, 16.5) }, USER_MOVE);
                  })
                  .catch(() => {});
              }
              return true;
            }

            const isDcOfficeHit =
              layerId === 'news-pins-dc-office' ||
              layerId === 'news-pins-dc-office-count';
            const isMiniOrbitCenterHit =
              layerId === 'news-pins-mini-orbit-center' ||
              layerId === 'news-pins-mini-orbit-center-count';
            const isStreetStackHit =
              layerId === 'news-pins-street-stack' ||
              layerId === 'news-pins-street-stack-count';

            if (isDcOfficeHit || isMiniOrbitCenterHit || isStreetStackHit) {
              const nodeId = String(hit.properties?.id ?? hit.id ?? '');
              hideTooltip();
              onHoverBloomRef.current?.(null);
              if (nodeId) {
                onOpenBloomRef.current?.(nodeId);
              }
              return true;
            }

            if (hit.properties?.pin_type === NEWS_OVERLAY_SPEC.pin_type) {
              hideTooltip();
              onCloseBloomRef.current?.();
              onHoverBloomRef.current?.(null);
              onCloseOverlayBloomRef.current?.();
              clearOverlayBloomHover();
              const pinId = String(hit.properties.id ?? hit.id ?? '');
              if (!pinId) return true;
              const coords: [number, number] =
                hit.geometry.type === 'Point'
                  ? (hit.geometry.coordinates as [number, number])
                  : [e.lngLat.lng, e.lngLat.lat];
              if (lensRef.current === 'travel') {
                openCoRenderedTravelAlertPin(pinId, coords);
              } else {
                openNewsPin(pinId, coords);
              }
              return true;
            }
          }
        }
      }
      return false;
    };

    const handleMapClick = (e: MapLayerMouseEvent) => {
      const newsClickFirst =
        lensRef.current === 'travel' &&
        travelShowNewsAlertsRef.current &&
        activeDevelopingEventIdRef.current === null;
      // News takes priority over Travel when co-rendered (matches visual z-order)
      if (newsClickFirst && handleNewsClick(e)) return;

      // 1. Prioritize Food clusters, stacks, mini-orbits & Food POIs when Food lens is active
      if (lensRef.current === 'food') {
        const foodInteractiveLayers = [
          'food-pois-video-badge',
          'food-pois-pin',
          'food-pois-street-stack-count',
          'food-pois-street-stack',
          'food-pois-mini-orbit-center-count',
          'food-pois-mini-orbit-center',
          'food-clusters',
        ].filter((id) => map.getLayer(id));

        if (foodInteractiveLayers.length > 0) {
          const queryGeometry: [[number, number], [number, number]] = [
            [e.point.x - 10, e.point.y - 10],
            [e.point.x + 10, e.point.y + 10],
          ];
          const foodHits = map.queryRenderedFeatures(queryGeometry, {
            layers: foodInteractiveLayers,
          });
          if (foodHits.length > 0) {
            const hit = foodHits[0];
            const layerId = hit.layer.id;
            if (layerId === 'food-clusters') {
              hideTooltip();
              onCloseOverlayBloomRef.current?.();
              clearOverlayBloomHover();
              const clusterId = Number(hit.properties?.cluster_id);
              const src = map.getSource('food-pois') as GeoJSONSource | undefined;
              const geomCoords =
                hit.geometry.type === 'Point'
                  ? (hit.geometry.coordinates as [number, number])
                  : ([e.lngLat.lng, e.lngLat.lat] as [number, number]);
              if (src && !Number.isNaN(clusterId)) {
                src
                  .getClusterExpansionZoom(clusterId)
                  .then((zoom) => {
                    map.easeTo({ center: geomCoords, zoom: Math.min(zoom + 0.5, 16.5) }, USER_MOVE);
                  })
                  .catch(() => {});
              }
              return;
            }

            const isFoodStreetStack =
              layerId === 'food-pois-street-stack' ||
              layerId === 'food-pois-street-stack-count';
            const isFoodMiniOrbit =
              layerId === 'food-pois-mini-orbit-center' ||
              layerId === 'food-pois-mini-orbit-center-count';
            if (isFoodStreetStack || isFoodMiniOrbit) {
              const nodeId = String(hit.properties?.id ?? hit.id ?? '');
              hideTooltip();
              clearOverlayBloomHover();
              if (nodeId) {
                onOpenOverlayBloomRef.current?.('food', nodeId);
              }
              return;
            }

            if (hit.properties?.pin_type === FOOD_OVERLAY_SPEC.pin_type) {
              hideTooltip();
              onCloseOverlayBloomRef.current?.();
              clearOverlayBloomHover();
              const pinId = String(hit.properties.id ?? hit.id ?? '');
              if (!pinId) return;
              const coords: [number, number] =
                hit.geometry.type === 'Point'
                  ? (hit.geometry.coordinates as [number, number])
                  : [e.lngLat.lng, e.lngLat.lat];
              openFoodPin(pinId, coords);
            }
            return;
          }
        }
      }

      // 1b. Prioritize Travel clusters, stacks, mini-orbits & Travel POIs when Travel lens is active
      if (lensRef.current === 'travel') {
        const travelInteractiveLayers = [
          'travel-pois-video-badge',
          'travel-pois-pin',
          'travel-pois-street-stack-count',
          'travel-pois-street-stack',
          'travel-pois-mini-orbit-center-count',
          'travel-pois-mini-orbit-center',
          'travel-clusters',
        ].filter((id) => map.getLayer(id));

        if (travelInteractiveLayers.length > 0) {
          const queryGeometry: [[number, number], [number, number]] = [
            [e.point.x - 10, e.point.y - 10],
            [e.point.x + 10, e.point.y + 10],
          ];
          const travelHits = map.queryRenderedFeatures(queryGeometry, {
            layers: travelInteractiveLayers,
          });
          if (travelHits.length > 0) {
            const hit = travelHits[0];
            const layerId = hit.layer.id;
            if (layerId === 'travel-clusters') {
              hideTooltip();
              onCloseBloomRef.current?.();
              onHoverBloomRef.current?.(null);
              onCloseOverlayBloomRef.current?.();
              clearOverlayBloomHover();
              const clusterId = Number(hit.properties?.cluster_id);
              const src = map.getSource('travel-pois') as GeoJSONSource | undefined;
              const geomCoords =
                hit.geometry.type === 'Point'
                  ? (hit.geometry.coordinates as [number, number])
                  : ([e.lngLat.lng, e.lngLat.lat] as [number, number]);
              if (src && !Number.isNaN(clusterId)) {
                src
                  .getClusterExpansionZoom(clusterId)
                  .then((zoom) => {
                    map.easeTo({ center: geomCoords, zoom: Math.min(zoom + 0.5, 16.5) }, USER_MOVE);
                  })
                  .catch(() => {});
              }
              return;
            }

            const isTravelStreetStack =
              layerId === 'travel-pois-street-stack' ||
              layerId === 'travel-pois-street-stack-count';
            const isTravelMiniOrbit =
              layerId === 'travel-pois-mini-orbit-center' ||
              layerId === 'travel-pois-mini-orbit-center-count';
            if (isTravelStreetStack || isTravelMiniOrbit) {
              const nodeId = String(hit.properties?.id ?? hit.id ?? '');
              hideTooltip();
              clearOverlayBloomHover();
              if (nodeId) {
                onOpenOverlayBloomRef.current?.('travel', nodeId);
              }
              return;
            }

            if (hit.properties?.pin_type === TRAVEL_OVERLAY_SPEC.pinType) {
              hideTooltip();
              onCloseBloomRef.current?.();
              onHoverBloomRef.current?.(null);
              onCloseOverlayBloomRef.current?.();
              clearOverlayBloomHover();
              const pinId = String(hit.properties.id ?? hit.id ?? '');
              if (!pinId) return;
              const coords: [number, number] =
                hit.geometry.type === 'Point'
                  ? (hit.geometry.coordinates as [number, number])
                  : [e.lngLat.lng, e.lngLat.lat];
              openTravelPin(pinId, coords);
              return;
            }
          }
        }
      }

      // 2a. Check Event Story Mode numbered step markers first (inspects inline; never opens NewsPinDrawer)
      if (activeDevelopingEventIdRef.current !== null) {
        const eventInteractiveLayers = [
          'developing-event-pins-number',
          'developing-event-pins-circle',
        ].filter((id) => map.getLayer(id));

        if (eventInteractiveLayers.length > 0) {
          const queryGeometry: [[number, number], [number, number]] = [
            [e.point.x - 10, e.point.y - 10],
            [e.point.x + 10, e.point.y + 10],
          ];
          const eventHits = map.queryRenderedFeatures(queryGeometry, {
            layers: eventInteractiveLayers,
          });
          if (eventHits.length > 0) {
            hideTooltip();
            const hit = eventHits[0];
            const clusterId = String(hit.properties?.cluster_id ?? hit.id ?? '');
            if (clusterId) {
              selectEventStep(clusterId, { focusDrawer: true });
            }
            return;
          }
        }
      }

      if (!newsClickFirst && handleNewsClick(e)) return;

      // Clicking outside an active news bloom collapses it first without selecting the district underneath
      if (activeBloomIdRef?.current) {
        onCloseBloomRef.current?.();
        onHoverBloomRef.current?.(null);
        return;
      }

      // Clicking outside an active Food/Travel overlay bloom collapses it first without selecting alerts/district underneath
      if (
        activeOverlayBloomRef?.current &&
        activeOverlayBloomRef.current.overlay !== 'alerts'
      ) {
        onCloseOverlayBloomRef.current?.();
        clearOverlayBloomHover();
        return;
      }

      // 3. Check Official Public-Safety Alert clusters, stacks, mini-orbits & pins when Alerts overlay is ON
      if (overlaysRef.current.alerts) {
        const alertInteractiveLayers = [
          'alert-pins-severity-pip',
          'alert-pins-exact',
          'alert-pins-district',
          'alert-pins-national',
          'alert-pins-street-stack-count',
          'alert-pins-street-stack',
          'alert-pins-mini-orbit-center-count',
          'alert-pins-mini-orbit-center',
          'alert-cluster-pip',
          'alert-cluster-count',
          'alert-clusters',
        ].filter((id) => map.getLayer(id));

        if (alertInteractiveLayers.length > 0) {
          const queryGeometry: [[number, number], [number, number]] = [
            [e.point.x - 8, e.point.y - 8],
            [e.point.x + 8, e.point.y + 8],
          ];
          const alertHits = map.queryRenderedFeatures(queryGeometry, {
            layers: alertInteractiveLayers,
          });
          if (alertHits.length > 0) {
            const hit = alertHits[0];
            const layerId = hit.layer.id;
            if (
              layerId === 'alert-clusters' ||
              layerId === 'alert-cluster-count' ||
              layerId === 'alert-cluster-pip'
            ) {
              hideTooltip();
              onCloseOverlayBloomRef.current?.();
              clearOverlayBloomHover();
              const clusterId = Number(hit.properties?.cluster_id);
              const src = map.getSource('alert-pins') as GeoJSONSource | undefined;
              const geomCoords =
                hit.geometry.type === 'Point'
                  ? (hit.geometry.coordinates as [number, number])
                  : ([e.lngLat.lng, e.lngLat.lat] as [number, number]);
              if (src && !Number.isNaN(clusterId)) {
                src
                  .getClusterExpansionZoom(clusterId)
                  .then((zoom) => {
                    map.easeTo({ center: geomCoords, zoom: Math.min(zoom + 0.5, 16.5) }, USER_MOVE);
                  })
                  .catch(() => {});
              }
              return;
            }

            const isAlertStreetStack =
              layerId === 'alert-pins-street-stack' ||
              layerId === 'alert-pins-street-stack-count';
            const isAlertMiniOrbit =
              layerId === 'alert-pins-mini-orbit-center' ||
              layerId === 'alert-pins-mini-orbit-center-count';
            if (isAlertStreetStack || isAlertMiniOrbit) {
              const nodeId = String(hit.properties?.id ?? hit.id ?? '');
              hideTooltip();
              clearOverlayBloomHover();
              if (nodeId) {
                onOpenOverlayBloomRef.current?.('alerts', nodeId);
              }
              return;
            }

            if (hit.properties?.pin_type === ALERT_OVERLAY_SPEC.pin_type) {
              hideTooltip();
              onCloseOverlayBloomRef.current?.();
              clearOverlayBloomHover();
              const alertId = String(hit.properties.id ?? hit.id ?? '');
              if (!alertId) return;
              const coords = resolveAlertClickCoordinates(
                hit.properties.location_precision,
                hit.geometry.type,
                hit.geometry.type === 'Point' ? hit.geometry.coordinates : undefined,
                [e.lngLat.lng, e.lngLat.lat]
              );
              openAlertDetail(alertId, coords);
              return;
            }
          }
        }
      }

      // Clicking outside an active overlay bloom collapses it first without selecting the district underneath
      if (activeOverlayBloomRef?.current) {
        onCloseOverlayBloomRef.current?.();
        clearOverlayBloomHover();
        return;
      }

      const interactiveLayers = [
        'districts-hit',
      ].filter((id) => map.getLayer(id));

      if (interactiveLayers.length === 0) return;

      const features = map.queryRenderedFeatures(e.point, { layers: interactiveLayers });
      if (features.length > 0) {
        hideTooltip();
        const feat = features[0];
        const code = feat.properties?.district_code as string;
        if (!code) return;

        if (crisisClusteredRef.current) {
          const clickState = useMapStore.getState();
          const matchingSteps = getLocalizedEventSteps(
            clickState.activeDevelopingEventDetail,
            clickState.selectedEventBstDate
          ).filter((step) => step.districtSlug === code);
          if (matchingSteps.length > 0) {
            const sample = matchingSteps[0];
            const count = matchingSteps.length;
            const sumLng = matchingSteps.reduce((acc, s) => acc + s.lng, 0);
            const sumLat = matchingSteps.reduce((acc, s) => acc + s.lat, 0);
            setEventLocationFilter(
              {
                labelEn: `${sample.districtNameEn} · ${count}`,
                labelBn: `${sample.districtNameBn} · ${formatNumber(count, 'bn')}`,
                clusterIds: matchingSteps.map((s) => s.clusterId),
                districtSlug: code,
              },
              { focusDrawer: true }
            );
            const viewportWidth =
              containerRef.current?.clientWidth ||
              (typeof window !== 'undefined' ? window.innerWidth : 1000);
            const viewportHeight =
              containerRef.current?.clientHeight ||
              (typeof window !== 'undefined' ? window.innerHeight : 800);
            const padding = computeV2MapPadding({
              ...resolveV2PanelCamera(useMapStore.getState()),
              viewportWidth,
              viewportHeight,
            });
            moveCamera(map, {
              center: [sumLng / count, sumLat / count],
              zoom: Math.max(map.getZoom(), 9.4),
              duration: 500,
              padding,
            });
          }
          return;
        }

        selectDistrict(code, lensRef.current === 'news' ? 'news' : 'map');
      }
    };

    canvas.addEventListener('pointerdown', handlePointerDown, { passive: true });
    canvas.addEventListener('pointermove', handlePointerMove, { passive: true });
    canvas.addEventListener('touchstart', handleTouchStart, { passive: true });
    canvas.addEventListener('mouseleave', handleMouseLeave);

    const clearHoverAndHideTooltip = () => {
      setFoodHoverState(null);
      setTravelHoverState(null);
      setNewsHoverState(null);
      setAlertHoverState(null);
      setEventStepHoverState(null);
      onHoverBloomRef.current?.(null);
      clearOverlayBloomHover();
      hideTooltip();
    };
    map.on('movestart', clearHoverAndHideTooltip);
    map.on('dragstart', clearHoverAndHideTooltip);
    map.on('zoomstart', clearHoverAndHideTooltip);
    map.on('mousemove', handleMapMouseMove);
    map.on('click', handleMapClick);

    return () => {
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('touchstart', handleTouchStart);
      canvas.removeEventListener('mouseleave', handleMouseLeave);
      map.off('movestart', clearHoverAndHideTooltip);
      map.off('dragstart', clearHoverAndHideTooltip);
      map.off('zoomstart', clearHoverAndHideTooltip);
      map.off('mousemove', handleMapMouseMove);
      map.off('click', handleMapClick);
    };
  }, [
    map,
    containerRef,
    tooltipRef,
    hoveredDistrictRef,
    hoveredFoodIdRef,
    hoveredTravelIdRef,
    hoveredNewsIdRef,
    activeBloomIdRef,
    activeOverlayBloomRef,
    hoveredAlertIdRef,
    hoveredEventStepIdRef,
    weatherSnapshotsRef,
    selectDistrict,
    openFoodPin,
    openTravelPin,
    openCoRenderedTravelAlertPin,
    openColocatedNews,
    openNewsPin,
    openAlertDetail,
    selectEventStep,
    setEventLocationFilter,
    setHoveredDistrict,
    setHoveredFoodPinId,
    setHoveredTravelPinId,
    setHoveredNewsPinId,
    setHoveredAlertPinId,
  ]);

  // Back/Forward restores the camera saved in the URL, so the selection it restores must not fly.
  // Capture runs this before the URL sync's own popstate listener changes the store.
  const cameraRestoredRef = useRef(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const handlePopstate = () => {
      cameraRestoredRef.current = parseV2UrlState(window.location.search).camera !== null;
      clearTimeout(timer);
      timer = setTimeout(() => {
        cameraRestoredRef.current = false;
      }, 100);
    };
    window.addEventListener('popstate', handlePopstate, { capture: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('popstate', handlePopstate, { capture: true });
    };
  }, []);

  // Sync selected district outline & camera framing
  useEffect(() => {
    if (!map) return;

    if (map.getLayer('districts-selected-fill')) {
      map.setFilter('districts-selected-fill', [
        '==',
        ['get', 'district_code'],
        selectedDistrictCode || '',
      ]);
    }

    if (map.getLayer('districts-selected-outline')) {
      map.setFilter('districts-selected-outline', [
        '==',
        ['get', 'district_code'],
        selectedDistrictCode || '',
      ]);
    }

    if (!selectedDistrictCode || cameraRestoredRef.current) return;
    // Clicking a colocated pill at high zoom must not zoom back out to the district overview
    if (useMapStore.getState().newsColocatedFilterIds !== null) return;
    // A place, story, alert or event over the district frames its own pin
    if (!resolveV2PanelCamera(useMapStore.getState()).districtOpen) return;
    flyToDistrict(selectedDistrictCode);
  }, [map, selectedDistrictCode, panelOpen, flyToDistrict]);

  // Sync active layers & language visibility (do not gate on isStyleLoaded, which
  // temporarily flips false while zoomed-in tiles load during flyTo)
  useEffect(() => {
    if (!map || !map.getStyle()) return;

    const developingEventActive = activeDevelopingEventId !== null;
    const developingEventAffectedSlugs = developingEventActive
      ? getAffectedDistrictSlugs(activeDevelopingEventDetail)
      : [];
    const developingEventClustered =
      developingEventActive &&
      shouldUseCrisisClusterMode(
        activeDevelopingEventDetail,
        selectedEventBstDate,
        eventMapView
      );
    const developingEventDistrictCounts = developingEventActive
      ? countEventUpdatesByDistrictSlug(activeDevelopingEventDetail, selectedEventBstDate)
      : undefined;
    const activeOverlayBloom = activeOverlayBloomRef?.current ?? null;
    const resolveRepId = (
      repMapRef: React.MutableRefObject<Map<string, string>> | undefined,
      id: string | null
    ): string | null => (id ? (repMapRef?.current.get(id) ?? id) : null);

    syncMapLayerState(map, {
      theme,
      language,
      lens: effectiveLens,
      overlays,
      weatherMetric,
      alertsStatus: getDataStatus('alerts'),
      hoveredDistrictCode: hoveredDistrictRef.current,
      selectedDistrictCode,
      hoveredFoodPinId: hoveredFoodIdRef.current,
      selectedFoodPinId: resolveRepId(foodMemberRepMapRef, selectedFoodIdRef.current),
      foodBloomActiveId:
        activeOverlayBloom?.overlay === 'food' ? activeOverlayBloom.id : null,
      hoveredTravelPinId: hoveredTravelIdRef.current,
      selectedTravelPinId: resolveRepId(travelMemberRepMapRef, selectedTravelIdRef.current),
      travelBloomActiveId:
        activeOverlayBloom?.overlay === 'travel' ? activeOverlayBloom.id : null,
      travelShowNewsAlerts,
      newsCategories,
      newsTimeWindow,
      newsBloomActiveId: activeBloomIdRef?.current ?? null,
      hoveredNewsPinId: hoveredNewsIdRef.current,
      selectedNewsPinId: resolveRepId(newsMemberRepMapRef, selectedNewsIdRef.current),
      hoveredAlertPinId: hoveredAlertIdRef.current,
      selectedAlertPinId: resolveRepId(alertMemberRepMapRef, selectedAlertIdRef.current),
      alertBloomActiveId:
        activeOverlayBloom?.overlay === 'alerts' ? activeOverlayBloom.id : null,
      developingEventActive,
      developingEventTier: activeDevelopingEventDetail?.sensitivity_tier,
      developingEventAffectedSlugs,
      developingEventMapView: eventMapView,
      developingEventClustered,
      developingEventDistrictCounts,
      developingEventShowDistrictHeat: eventShowDistrictHeat,
      developingEventAutoDissolveHeatmap: eventAutoDissolveHeatmap,
      hoveredEventStepId: hoveredEventStepIdRef.current,
      selectedEventStepId,
      showExploredLayer,
      exploredDistrictSlugs,
      alertFeatures: alertGeoJsonRef?.current?.features as unknown as
        | MapLayerContext['alertFeatures']
        | undefined,
    });

    if (!overlays.alerts && tooltipRef.current && hoveredAlertIdRef.current !== null) {
      if (map.getSource('alert-pins')) {
        try {
          map.setFeatureState(
            { source: 'alert-pins', id: hoveredAlertIdRef.current },
            { hover: false }
          );
        } catch {
          // Ignore transient source transition
        }
      }
      hoveredAlertIdRef.current = null;
      setHoveredAlertPinId(null);
      tooltipRef.current.style.display = 'none';
    }

    if (effectiveLens !== 'food' && tooltipRef.current && hoveredFoodIdRef.current !== null) {
      if (map.getSource('food-pois')) {
        try {
          map.setFeatureState(
            { source: 'food-pois', id: hoveredFoodIdRef.current },
            { hover: false }
          );
        } catch {
          // Ignore transient source transition
        }
      }
      hoveredFoodIdRef.current = null;
      setHoveredFoodPinId(null);
      tooltipRef.current.style.display = 'none';
    }

    if (effectiveLens !== 'travel' && tooltipRef.current && hoveredTravelIdRef.current !== null) {
      if (map.getSource('travel-pois')) {
        try {
          map.setFeatureState(
            { source: 'travel-pois', id: hoveredTravelIdRef.current },
            { hover: false }
          );
        } catch {
          // Ignore transient source transition
        }
      }
      hoveredTravelIdRef.current = null;
      setHoveredTravelPinId(null);
      tooltipRef.current.style.display = 'none';
    }

    if (
      ((effectiveLens !== 'news' &&
        !(effectiveLens === 'travel' && travelShowNewsAlerts)) ||
        activeDevelopingEventId !== null) &&
      hoveredNewsIdRef.current !== null
    ) {
      if (map.getSource('news-pins')) {
        try {
          map.setFeatureState(
            { source: 'news-pins', id: hoveredNewsIdRef.current },
            { hover: false }
          );
        } catch {
          // Ignore transient source transition
        }
      }
      hoveredNewsIdRef.current = null;
      setHoveredNewsPinId(null);
      if (tooltipRef.current) {
        tooltipRef.current.style.display = 'none';
      }
    }
  }, [
    map,
    theme,
    language,
    effectiveLens,
    overlays,
    weatherMetric,
    selectedDistrictCode,
    travelShowNewsAlerts,
    newsCategories,
    newsTimeWindow,
    activeDevelopingEventId,
    activeDevelopingEventDetail,
    selectedEventBstDate,
    selectedEventStepId,
    eventMapView,
    eventShowDistrictHeat,
    eventAutoDissolveHeatmap,
    showExploredLayer,
    exploredDistrictSlugs,
    hoveredDistrictRef,
    hoveredFoodIdRef,
    selectedFoodIdRef,
    hoveredTravelIdRef,
    selectedTravelIdRef,
    hoveredNewsIdRef,
    selectedNewsIdRef,
    activeBloomIdRef,
    activeOverlayBloomRef,
    hoveredAlertIdRef,
    selectedAlertIdRef,
    foodMemberRepMapRef,
    travelMemberRepMapRef,
    newsMemberRepMapRef,
    alertMemberRepMapRef,
    alertGeoJsonRef,
    hoveredEventStepIdRef,
    tooltipRef,
    setHoveredFoodPinId,
    setHoveredTravelPinId,
    setHoveredNewsPinId,
    setHoveredAlertPinId,
  ]);

  return { flyToDistrict };
}
