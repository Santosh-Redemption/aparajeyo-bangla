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
  type AlertLocationPrecision,
  type AlertSeverity,
  type LocationPrecision,
  type NewsCategory as ContractNewsCategory,
} from '@/features/news';
import { formatCompactNumber, formatDecimal, t } from '@/i18n/map';
import { getDataStatus } from '@/config/dataStatus';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { DISTRICT_OFFICE_NAMES_BN } from '@/lib/districtOfficeCoords';
import { computeV2MapPadding, resolveV2PanelCamera } from '@/lib/mapPadding';
import { parseV2UrlState } from '@/lib/mapUrlState';
import { TRAVEL_CATEGORY_COLOR, getTravelCategoryLabel } from '@/lib/travelMeta';
import { useMapStore } from '@/store/useMapStore';
import { useRegisterFitDistrictBounds } from '../MapContext';
import {
  DEVELOPING_EVENT_PINS_SOURCE_ID,
  computeFeatureBounds,
  getAffectedDistrictSlugs,
  getDevelopingEventAccentColor,
} from '../layers';
import { parseColocatedMemberIds } from '../layers/news';
import { syncMapLayerState } from '../installMapLayers';
import {
  renderAlertPinTooltip,
  renderDevelopingEventStepTooltip,
  renderDistrictTooltip,
  renderFoodClusterTooltip,
  renderFoodPinTooltip,
  renderNewsClusterTooltip,
  renderNewsPinTooltip,
  renderTravelClusterTooltip,
  renderTravelPinTooltip,
  renderWeatherDistrictTooltip,
  showClampedTooltip,
} from '../tooltip';
import type { ActiveDistrictWeatherSnapshot } from './useWeatherSync';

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
  hoveredAlertIdRef: React.MutableRefObject<string | null>;
  selectedAlertIdRef: React.MutableRefObject<string | null>;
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
  hoveredAlertIdRef,
  selectedAlertIdRef,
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
  const selectedEventStepId = useMapStore((s) => s.selectedEventStepId);
  const registerFitDistrictBounds = useRegisterFitDistrictBounds();

  const newsTimeWindow = useMemo(
    () => getNewsTimeWindow(newsDate, newsScrubberMinute),
    [newsDate, newsScrubberMinute]
  );

  const selectDistrict = useMapStore((s) => s.selectDistrict);
  const setOverlay = useMapStore((s) => s.setOverlay);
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

  const themeRef = useRef(theme);
  const languageRef = useRef(language);
  const lensRef = useRef(effectiveLens);
  const overlaysRef = useRef(overlays);
  const weatherMetricRef = useRef(weatherMetric);
  const activeDevelopingEventIdRef = useRef(activeDevelopingEventId);
  const travelShowNewsAlertsRef = useRef(travelShowNewsAlerts);

  useLayoutEffect(() => {
    themeRef.current = theme;
    languageRef.current = language;
    lensRef.current = effectiveLens;
    overlaysRef.current = overlays;
    weatherMetricRef.current = weatherMetric;
    activeDevelopingEventIdRef.current = activeDevelopingEventId;
    travelShowNewsAlertsRef.current = travelShowNewsAlerts;
  }, [
    theme,
    language,
    effectiveLens,
    overlays,
    weatherMetric,
    activeDevelopingEventId,
    travelShowNewsAlerts,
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

      const { panelOpen: covered, detent } = resolveV2PanelCamera(useMapStore.getState());
      const padding = computeV2MapPadding({
        panelOpen: covered,
        viewportWidth: containerWidth,
        viewportHeight: containerHeight,
        detent,
      });

      map.flyTo({
        center,
        zoom: 8.8,
        duration: 1100,
        essential: true,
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

      const { panelOpen: covered, detent } = resolveV2PanelCamera(useMapStore.getState());
      const padding = computeV2MapPadding({
        panelOpen: covered,
        viewportWidth: containerWidth,
        viewportHeight: containerHeight,
        detent,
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

    const hideTooltip = () => {
      if (tooltipRef.current) {
        tooltipRef.current.style.display = 'none';
      }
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
      setAlertHoverState(null);
      setEventStepHoverState(null);
      clearDistrictHover();
      hideTooltip();
    };

    const handleMapMouseMove = (e: MapLayerMouseEvent) => {
      const origEvent = e.originalEvent as (MouseEvent & { pointerType?: string }) | undefined;
      if (lastPointerType === 'touch' || origEvent?.pointerType === 'touch') {
        hideTooltip();
        return;
      }

      // 1. Check active Food POI / cluster layers first
      if (lensRef.current === 'food') {
        const foodLayers = [
          'food-pois-video-badge',
          'food-pois-glyph',
          'food-pois-circle',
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
            setNewsHoverState(null);
            clearDistrictHover();
            canvas.style.cursor = 'pointer';

            if (hit.layer.id === 'food-clusters') {
              setFoodHoverState(null);
              const count = Number(hit.properties?.point_count ?? 0);
              if (tooltipRef.current) {
                renderFoodClusterTooltip(tooltipRef.current, {
                  count,
                  language: languageRef.current,
                });
                showClampedTooltip(tooltipRef.current, e.point);
              }
              return;
            }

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
              const viewCountLabel = `${formatCompactNumber(viewCount, currentLang)} ${t(
                'food.viewsUnit',
                currentLang
              )}`;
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

      // 1b. Check active Travel POI / cluster layers when Travel lens is active
      if (lensRef.current === 'travel') {
        const travelLayers = [
          'travel-pois-video-badge',
          'travel-pois-glyph',
          'travel-pois-circle',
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
            setNewsHoverState(null);
            clearDistrictHover();
            canvas.style.cursor = 'pointer';

            if (hit.layer.id === 'travel-clusters') {
              setTravelHoverState(null);
              const count = Number(hit.properties?.point_count ?? 0);
              if (tooltipRef.current) {
                renderTravelClusterTooltip(tooltipRef.current, {
                  count,
                  language: languageRef.current,
                });
                showClampedTooltip(tooltipRef.current, e.point);
              }
              return;
            }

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
              const viewCountLabel = `${formatCompactNumber(viewCount, currentLang)} ${t(
                'travel.viewsUnit',
                currentLang
              )}`;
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

      // 2b. Check active News clusters, DC Office / Beat Orbit nodes & individual pins (News lens or co-rendered Travel news alerts)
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
          'news-pins-orbit-alert-pip',
          'news-pins-orbit-count',
          'news-pins-orbit-beat',
          'news-pins-alert-pip',
          'news-pins-exact',
          'news-pins-upazila',
          'news-pins-district',
          'news-clusters',
        ].filter((id) => map.getLayer(id));

        if (newsLayers.length > 0) {
          let newsHits: ReturnType<MapLibreMap['queryRenderedFeatures']> = [];
          try {
            newsHits = map.queryRenderedFeatures(e.point, { layers: newsLayers });
          } catch {
            return;
          }
          if (newsHits.length > 0) {
            const hit = newsHits[0];
            clearDistrictHover();
            canvas.style.cursor = 'pointer';

            const layerId = hit.layer.id;
            const isDcOfficeHit =
              layerId === 'news-pins-dc-office' ||
              layerId === 'news-pins-dc-office-count';
            const isMiniOrbitCenterHit =
              layerId === 'news-pins-mini-orbit-center' ||
              layerId === 'news-pins-mini-orbit-center-count';
            const isOrbitBeatHit =
              layerId === 'news-pins-orbit-beat' ||
              layerId === 'news-pins-orbit-count' ||
              layerId === 'news-pins-orbit-alert-pip';

            if (
              layerId === 'news-clusters' ||
              isDcOfficeHit ||
              isMiniOrbitCenterHit ||
              isOrbitBeatHit
            ) {
              setNewsHoverState(null);
              if (tooltipRef.current) {
                const currentLang = languageRef.current;
                const isBn = currentLang === 'bn';
                if (isDcOfficeHit) {
                  const count = Number(hit.properties?.orbit_total_count ?? 0);
                  const title = isBn
                    ? String(hit.properties?.dc_label_bn || 'জেলা প্রশাসকের কার্যালয়')
                    : String(hit.properties?.dc_label_en || 'DC OFFICE');
                  renderNewsClusterTooltip(tooltipRef.current, {
                    count,
                    language: currentLang,
                    kind: 'dc_office',
                    title,
                  });
                } else if (isOrbitBeatHit) {
                  const count = Number(hit.properties?.colocated_count ?? 0);
                  const rawCat = String(hit.properties?.category ?? '');
                  const beatCat = Object.prototype.hasOwnProperty.call(
                    NEWS_CATEGORY_STYLE,
                    rawCat
                  )
                    ? (rawCat as ContractNewsCategory)
                    : 'other';
                  const catMeta = NEWS_CATEGORY_STYLE[beatCat] ?? NEWS_CATEGORY_STYLE.other;
                  const catLabel = isBn ? catMeta.label_bn : catMeta.label_en;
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
                    kind: 'orbit_beat',
                    title: districtName ? `${districtName} · ${catLabel}` : catLabel,
                  });
                } else if (isMiniOrbitCenterHit) {
                  const count = Number(hit.properties?.orbit_total_count ?? 0);
                  renderNewsClusterTooltip(tooltipRef.current, {
                    count,
                    language: currentLang,
                    kind: 'colocated',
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
              return;
            }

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
            return;
          }
        }
      }

      setNewsHoverState(null);

      // 3. Check active Official Public-Safety Alert pins when Alerts overlay is ON
      if (overlaysRef.current.alerts) {
        const alertLayers = ['alert-pins-glyph', 'alert-pins-circle', 'alert-pins-ring'].filter(
          (id) => map.getLayer(id)
        );
        if (alertLayers.length > 0) {
          const queryGeometry: [[number, number], [number, number]] = [
            [e.point.x - 8, e.point.y - 8],
            [e.point.x + 8, e.point.y + 8],
          ];
          const alertHits = map.queryRenderedFeatures(queryGeometry, { layers: alertLayers });
          if (alertHits.length > 0) {
            const hit = alertHits[0];
            clearDistrictHover();
            canvas.style.cursor = 'pointer';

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
              const sev = (hit.properties?.severity as AlertSeverity | undefined) ?? 'moderate';
              const sevMeta = ALERT_SEVERITY_STYLE[sev] ?? ALERT_SEVERITY_STYLE.moderate;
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
                severityLabel: isBn ? sevMeta.label_bn : sevMeta.label_en,
                severityGlyph: sevMeta.glyph,
                severityColor: sevMeta.color,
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

      const interactiveLayers = [
        'districts-alert-badge',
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
              nameEn: weatherSnap.nameEn || nameEn,
              nameBn: weatherSnap.nameBn || nameBn,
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

    const handleMapClick = (e: MapLayerMouseEvent) => {
      // 1. Prioritize Food clusters & Food POIs when Food lens is active
      if (lensRef.current === 'food') {
        const foodInteractiveLayers = [
          'food-pois-video-badge',
          'food-pois-glyph',
          'food-pois-circle',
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
            if (hit.layer.id === 'food-clusters') {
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
                    map.easeTo({ center: geomCoords, zoom: Math.min(zoom + 0.5, 16.5) });
                  })
                  .catch(() => {});
              }
              return;
            }

            if (hit.properties?.pin_type === FOOD_OVERLAY_SPEC.pin_type) {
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

      // 1b. Prioritize Travel clusters & Travel POIs when Travel lens is active
      if (lensRef.current === 'travel') {
        const travelInteractiveLayers = [
          'travel-pois-video-badge',
          'travel-pois-glyph',
          'travel-pois-circle',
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
            if (hit.layer.id === 'travel-clusters') {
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
                    map.easeTo({ center: geomCoords, zoom: Math.min(zoom + 0.5, 16.5) });
                  })
                  .catch(() => {});
              }
              return;
            }

            if (hit.properties?.pin_type === TRAVEL_OVERLAY_SPEC.pinType) {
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
            const hit = eventHits[0];
            const clusterId = String(hit.properties?.cluster_id ?? hit.id ?? '');
            if (clusterId) {
              selectEventStep(clusterId);
            }
            return;
          }
        }
      }

      // 2b. Check News clusters, DC Office / Beat Orbit nodes & News pins (News lens or co-rendered Travel news alerts)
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
          'news-pins-orbit-alert-pip',
          'news-pins-orbit-count',
          'news-pins-orbit-beat',
          'news-pins-alert-pip',
          'news-pins-exact',
          'news-pins-upazila',
          'news-pins-district',
          'news-clusters',
        ].filter((id) => map.getLayer(id));

        if (newsInteractiveLayers.length > 0) {
          let newsHits: ReturnType<MapLibreMap['queryRenderedFeatures']> = [];
          try {
            newsHits = map.queryRenderedFeatures(e.point, {
              layers: newsInteractiveLayers,
            });
          } catch {
            return;
          }
          if (newsHits.length > 0) {
            const hit = newsHits[0];
            const layerId = hit.layer.id;
            if (layerId === 'news-clusters') {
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
                    map.easeTo({ center: geomCoords, zoom: Math.min(zoom + 0.5, 16.5) });
                  })
                  .catch(() => {});
              }
              return;
            }

            const isDcOfficeHit =
              layerId === 'news-pins-dc-office' ||
              layerId === 'news-pins-dc-office-count';
            const isMiniOrbitCenterHit =
              layerId === 'news-pins-mini-orbit-center' ||
              layerId === 'news-pins-mini-orbit-center-count';
            const isOrbitBeatHit =
              layerId === 'news-pins-orbit-beat' ||
              layerId === 'news-pins-orbit-count' ||
              layerId === 'news-pins-orbit-alert-pip';

            if (isDcOfficeHit || isMiniOrbitCenterHit || isOrbitBeatHit) {
              const memberIds = parseColocatedMemberIds(
                hit.properties?.colocated_member_ids,
                hit.properties?.id ?? hit.id
              );
              const slug = districtPcodeToSlug(String(hit.properties?.district_id ?? ''));
              const isTravel = lensRef.current === 'travel';
              const isBn = languageRef.current === 'bn';
              const districtName =
                slug && Object.prototype.hasOwnProperty.call(DISTRICT_OFFICE_NAMES_BN, slug)
                  ? isBn
                    ? DISTRICT_OFFICE_NAMES_BN[slug].bn
                    : DISTRICT_OFFICE_NAMES_BN[slug].en
                  : '';

              if (isDcOfficeHit) {
                const scopeLabel = districtName
                  ? isBn
                    ? `জেলা প্রশাসকের কার্যালয় · ${districtName}`
                    : `DC Office · ${districtName}`
                  : isBn
                    ? String(hit.properties?.dc_label_bn || 'জেলা প্রশাসকের কার্যালয়')
                    : String(hit.properties?.dc_label_en || 'DC Office');
                openColocatedNews(slug, memberIds, isTravel, {
                  initialCategory: 'all',
                  scopeLabel,
                });
              } else if (isOrbitBeatHit) {
                const rawCat = String(hit.properties?.category ?? '');
                const beatCat: ContractNewsCategory | 'all' =
                  Object.prototype.hasOwnProperty.call(NEWS_CATEGORY_STYLE, rawCat)
                    ? (rawCat as ContractNewsCategory)
                    : 'all';
                const catMeta =
                  beatCat !== 'all'
                    ? NEWS_CATEGORY_STYLE[beatCat]
                    : NEWS_CATEGORY_STYLE.other;
                const catLabel = isBn ? catMeta.label_bn : catMeta.label_en;
                const isDcBeat = hit.properties?.news_node_kind === 'dc_orbit_beat';
                const scopeLabel = isDcBeat
                  ? districtName
                    ? isBn
                      ? `জেলা প্রশাসকের কার্যালয় · ${districtName} · ${catLabel}`
                      : `DC Office · ${districtName} · ${catLabel}`
                    : catLabel
                  : districtName
                    ? `${districtName} · ${catLabel}`
                    : catLabel;
                openColocatedNews(slug, memberIds, isTravel, {
                  initialCategory: beatCat,
                  scopeLabel,
                });
              } else {
                openColocatedNews(slug, memberIds, isTravel, {
                  initialCategory: 'all',
                });
              }
              return;
            }

            if (hit.properties?.pin_type === NEWS_OVERLAY_SPEC.pin_type) {
              const pinId = String(hit.properties.id ?? hit.id ?? '');
              if (!pinId) return;
              const coords: [number, number] =
                hit.geometry.type === 'Point'
                  ? (hit.geometry.coordinates as [number, number])
                  : [e.lngLat.lng, e.lngLat.lat];
              if (lensRef.current === 'travel') {
                openCoRenderedTravelAlertPin(pinId, coords);
              } else {
                openNewsPin(pinId, coords);
              }
              return;
            }
          }
        }
      }

      // 3. Check Official Public-Safety Alert pins when Alerts overlay is ON
      if (overlaysRef.current.alerts) {
        const alertInteractiveLayers = [
          'alert-pins-glyph',
          'alert-pins-circle',
          'alert-pins-ring',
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
            if (hit.properties?.pin_type === ALERT_OVERLAY_SPEC.pin_type) {
              const alertId = String(hit.properties.id ?? hit.id ?? '');
              if (!alertId) return;
              const coords: [number, number] =
                hit.geometry.type === 'Point'
                  ? (hit.geometry.coordinates as [number, number])
                  : [e.lngLat.lng, e.lngLat.lat];
              openAlertDetail(alertId, coords);
              return;
            }
          }
        }
      }

      const interactiveLayers = [
        'districts-alert-badge',
        'districts-hit',
      ].filter((id) => map.getLayer(id));

      if (interactiveLayers.length === 0) return;

      const features = map.queryRenderedFeatures(e.point, { layers: interactiveLayers });
      if (features.length > 0) {
        const feat = features[0];
        const code = feat.properties?.district_code as string;
        if (!code) return;

        if (feat.layer.id === 'districts-alert-badge') {
          setOverlay('alerts', true);
          selectDistrict(code, 'alert');
        } else {
          selectDistrict(code, lensRef.current === 'news' ? 'news' : 'map');
        }
      }
    };

    canvas.addEventListener('pointerdown', handlePointerDown, { passive: true });
    canvas.addEventListener('pointermove', handlePointerMove, { passive: true });
    canvas.addEventListener('touchstart', handleTouchStart, { passive: true });
    canvas.addEventListener('mouseleave', handleMouseLeave);

    map.on('movestart', hideTooltip);
    map.on('dragstart', hideTooltip);
    map.on('zoomstart', hideTooltip);
    map.on('mousemove', handleMapMouseMove);
    map.on('click', handleMapClick);

    return () => {
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('touchstart', handleTouchStart);
      canvas.removeEventListener('mouseleave', handleMouseLeave);
      map.off('movestart', hideTooltip);
      map.off('dragstart', hideTooltip);
      map.off('zoomstart', hideTooltip);
      map.off('mousemove', handleMapMouseMove);
      map.off('click', handleMapClick);
    };
  }, [
    map,
    tooltipRef,
    hoveredDistrictRef,
    hoveredFoodIdRef,
    hoveredTravelIdRef,
    hoveredNewsIdRef,
    hoveredAlertIdRef,
    hoveredEventStepIdRef,
    weatherSnapshotsRef,
    selectDistrict,
    setOverlay,
    openFoodPin,
    openTravelPin,
    openCoRenderedTravelAlertPin,
    openColocatedNews,
    openNewsPin,
    openAlertDetail,
    selectEventStep,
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
      selectedFoodPinId: selectedFoodIdRef.current,
      hoveredTravelPinId: hoveredTravelIdRef.current,
      selectedTravelPinId: selectedTravelIdRef.current,
      travelShowNewsAlerts,
      newsCategories,
      newsTimeWindow,
      hoveredNewsPinId: hoveredNewsIdRef.current,
      selectedNewsPinId: selectedNewsIdRef.current,
      hoveredAlertPinId: hoveredAlertIdRef.current,
      selectedAlertPinId: selectedAlertIdRef.current,
      developingEventActive,
      developingEventTier: activeDevelopingEventDetail?.sensitivity_tier,
      developingEventAffectedSlugs,
      hoveredEventStepId: hoveredEventStepIdRef.current,
      selectedEventStepId,
    });

    if (!overlays.alerts && tooltipRef.current && hoveredAlertIdRef.current !== null) {
      hoveredAlertIdRef.current = null;
      setHoveredAlertPinId(null);
      tooltipRef.current.style.display = 'none';
    }

    if (effectiveLens !== 'food' && tooltipRef.current && hoveredFoodIdRef.current !== null) {
      hoveredFoodIdRef.current = null;
      setHoveredFoodPinId(null);
      tooltipRef.current.style.display = 'none';
    }

    if (effectiveLens !== 'travel' && tooltipRef.current && hoveredTravelIdRef.current !== null) {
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
    selectedEventStepId,
    hoveredDistrictRef,
    hoveredFoodIdRef,
    selectedFoodIdRef,
    hoveredTravelIdRef,
    selectedTravelIdRef,
    hoveredNewsIdRef,
    selectedNewsIdRef,
    hoveredAlertIdRef,
    selectedAlertIdRef,
    hoveredEventStepIdRef,
    tooltipRef,
    setHoveredFoodPinId,
    setHoveredTravelPinId,
    setHoveredNewsPinId,
    setHoveredAlertPinId,
  ]);

  return { flyToDistrict };
}
