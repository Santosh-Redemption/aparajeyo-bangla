'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type {
  AlertDetail,
  AlertOverlayFeatureCollection,
} from '@/features/news';
import { getDataStatus } from '@/config/dataStatus';
import { ALERTS_FETCH_LIMIT, isAlertListTruncated } from '@/lib/alertCounts';
import { getNewsService, isAlertsUnsupportedError, isNewsApiError } from '@/services/newsClient';
import {
  SEVERITY_RANK,
  alertSeverityToLevel,
  filterAlertOverlayFeatures,
  filterAlertsList,
  formatAlertBadgeLabel,
  mergeAlertsOverlayWithNational,
} from '@/lib/alerts';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { computeV2MapPadding } from '@/components/map/sheetPadding';
import { resolveV2PanelCamera } from '@/lib/mapPadding';
import { formatNumber } from '@/i18n/map';
import { moveCamera } from '@/lib/moveCamera';
import { useMapStore } from '@/store/useMapStore';
import type { SeverityLevel } from '@/types';
import { ensureAlertPinIconsForFeatures } from '../alertIcons';
import {
  EMPTY_GEOJSON,
  buildMemberRepMap,
  prepareAlertPinsAndBlooms,
  replaceMemberRepMap,
  type AlertBloomGroup,
} from '../layers';

export interface UseAlertsSyncParams {
  map: MapLibreMap | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  enrichedGeoJsonRef: React.MutableRefObject<GeoJSON.FeatureCollection | null>;
  districtCentroidsGeoJsonRef: React.MutableRefObject<GeoJSON.FeatureCollection | null>;
  alertGeoJsonRef: React.MutableRefObject<AlertOverlayFeatureCollection | null>;
  selectedAlertIdRef: React.MutableRefObject<string | null>;
  districtsReady: boolean;
  alertBloomGroupsRef?: React.MutableRefObject<Map<string, AlertBloomGroup>>;
  /** Optional shared member-ID -> representative-ID map (defaults to an internal ref). */
  alertMemberRepMapRef?: React.MutableRefObject<Map<string, string>>;
  onAlertBloomGroupsUpdated?: () => void;
}

function applyOfficialAlertsToDistrictGeoJson(
  districts: GeoJSON.FeatureCollection,
  centroids: GeoJSON.FeatureCollection,
  alertsList: readonly AlertDetail[]
): { districts: GeoJSON.FeatureCollection; centroids: GeoJSON.FeatureCollection } {
  const countsBySlug = new Map<string, number>();
  const highestBySlug = new Map<string, SeverityLevel>();

  for (const alert of alertsList) {
    if (!alert.is_active) continue;
    const sevLevel = alertSeverityToLevel(alert.severity);
    const affectedSlugs = new Set<string>();

    if (alert.primary_district_id) {
      const slug = districtPcodeToSlug(alert.primary_district_id);
      if (slug) affectedSlugs.add(slug);
    }
    for (const pcode of alert.affected_district_ids) {
      const slug = districtPcodeToSlug(pcode);
      if (slug) affectedSlugs.add(slug);
    }

    for (const slug of affectedSlugs) {
      countsBySlug.set(slug, (countsBySlug.get(slug) ?? 0) + 1);
      const prevSev = highestBySlug.get(slug);
      if (!prevSev || SEVERITY_RANK[sevLevel] > SEVERITY_RANK[prevSev]) {
        highestBySlug.set(slug, sevLevel);
      }
    }
  }

  const nextDistricts: GeoJSON.FeatureCollection = {
    ...districts,
    features: districts.features.map((f) => {
      const slug = String(f.properties?.district_code ?? '');
      const alertCount = countsBySlug.get(slug) ?? 0;
      const highestSeverity = highestBySlug.get(slug) ?? null;
      return {
        ...f,
        properties: {
          ...f.properties,
          alertCount,
          highestSeverity,
        },
      };
    }),
  };

  const nextCentroids: GeoJSON.FeatureCollection = {
    ...centroids,
    features: centroids.features.map((f) => {
      const slug = String(f.properties?.district_code ?? '');
      const alertCount = countsBySlug.get(slug) ?? 0;
      const highestSeverity = highestBySlug.get(slug) ?? null;
      return {
        ...f,
        properties: {
          ...f.properties,
          alertCount,
          alertCountEn: alertCount > 0 ? formatNumber(alertCount, 'en') : '',
          alertCountBn: alertCount > 0 ? formatNumber(alertCount, 'bn') : '',
          alertBadgeEn: formatAlertBadgeLabel(highestSeverity, alertCount, 'en'),
          alertBadgeBn: formatAlertBadgeLabel(highestSeverity, alertCount, 'bn'),
          highestSeverity,
        },
      };
    }),
  };

  return { districts: nextDistricts, centroids: nextCentroids };
}

/**
 * Synchronizes Contract v2.2 Official Public-Safety Alerts (`alert-pins` GeoJSON source,
 * `alertsList`, district outline/badge counts, and `alerts:all` SSE channel) against `useMapStore`.
 * Degrades cleanly when `NEXT_PUBLIC_NEWS_API_BASE_URL` is unset or when the upstream server
 * returns 400/404 for v2.2 alerts (never breaking News or Food).
 */
export function useAlertsSync({
  map,
  containerRef,
  enrichedGeoJsonRef,
  districtCentroidsGeoJsonRef,
  alertGeoJsonRef,
  selectedAlertIdRef,
  districtsReady,
  alertBloomGroupsRef,
  alertMemberRepMapRef: externalMemberRepMapRef,
  onAlertBloomGroupsUpdated,
}: UseAlertsSyncParams) {
  const fetchSeqRef = useRef(0);
  const internalMemberRepMapRef = useRef<Map<string, string>>(new Map());
  const alertMemberRepMapRef = externalMemberRepMapRef ?? internalMemberRepMapRef;
  const lastAppliedSelectedRepIdRef = useRef<string | null>(null);
  const lastFlyToRef = useRef<{ id: string; lng: number; lat: number } | null>(null);
  const [sseReady, setSseReady] = useState(false);

  const theme = useMapStore((s) => s.theme);
  const language = useMapStore((s) => s.language);
  const alertsOverlay = useMapStore((s) => s.alertsOverlay);
  const alertsList = useMapStore((s) => s.alertsList);
  const alertsStatus = useMapStore((s) => s.alertsStatus);
  const selectedAlertId = useMapStore((s) => s.selectedAlertId);
  const alertFlyToCoordinates = useMapStore((s) => s.alertFlyToCoordinates);
  const alertCategories = useMapStore((s) => s.alertCategories);
  const alertSeverities = useMapStore((s) => s.alertSeverities);
  const alertHighPriorityOnly = useMapStore((s) => s.alertHighPriorityOnly);
  const alertShowNational = useMapStore((s) => s.alertShowNational);

  const alertFilters = useMemo(
    () => ({
      categories: alertCategories,
      severities: alertSeverities,
      highPriorityOnly: alertHighPriorityOnly,
      showNational: alertShowNational,
    }),
    [alertCategories, alertSeverities, alertHighPriorityOnly, alertShowNational]
  );

  const setAlertsOverlay = useMapStore((s) => s.setAlertsOverlay);
  const setAlertsList = useMapStore((s) => s.setAlertsList);
  const upsertAlert = useMapStore((s) => s.upsertAlert);
  const expireAlert = useMapStore((s) => s.expireAlert);
  const setAlertsStatus = useMapStore((s) => s.setAlertsStatus);

  const themeRef = useRef(theme);
  const languageRef = useRef(language);

  useLayoutEffect(() => {
    themeRef.current = theme;
    languageRef.current = language;
  }, [theme, language]);

  const liveAlertsStatus = getDataStatus('alerts');
  const hasLiveNewsApi = getNewsService() !== null && liveAlertsStatus === 'live';

  // Fetch Official Alerts overlay + list when live News API is configured
  useEffect(() => {
    const newsService = getNewsService();
    if (!newsService || liveAlertsStatus !== 'live') {
      setAlertsStatus({ loading: false, sseConnected: false, unsupported: false, error: null });
      return;
    }

    let cancelled = false;
    const seq = ++fetchSeqRef.current;
    setAlertsStatus({ loading: true, error: null });

    Promise.all([
      newsService.getAlertsOverlay({ highPriorityOnly: false }),
      newsService.getAlertsList({ highPriorityOnly: false, limit: ALERTS_FETCH_LIMIT }),
    ])
      .then(([overlayFc, listResp]) => {
        if (cancelled || seq !== fetchSeqRef.current) return;
        setAlertsOverlay(overlayFc);
        setAlertsList(listResp.items);
        setAlertsStatus({
          loading: false,
          unsupported: false,
          error: null,
          truncated: isAlertListTruncated(listResp.items.length, listResp.total_count),
          reportedTotal:
            listResp.total_count > listResp.items.length ? listResp.total_count : null,
        });
        setSseReady(true);
      })
      .catch((err: unknown) => {
        if (cancelled || seq !== fetchSeqRef.current) return;
        if (isAlertsUnsupportedError(err)) {
          // Only an unsupported upstream clears the plotted stacks; transient
          // failures keep existing alert stacks interactive.
          alertGeoJsonRef.current = null;
          replaceMemberRepMap(alertMemberRepMapRef, new Map());
          if (alertBloomGroupsRef) {
            alertBloomGroupsRef.current = new Map();
            onAlertBloomGroupsUpdated?.();
          }
          (map?.getSource('alert-pins') as GeoJSONSource | undefined)?.setData(
            EMPTY_GEOJSON
          );
          setAlertsOverlay(null);
          setAlertsList([]);
          setAlertsStatus({
            loading: false,
            unsupported: true,
            sseConnected: false,
            error: null,
          });
          setSseReady(false);
          return;
        }
        const isBn = languageRef.current === 'bn';
        const message = isNewsApiError(err)
          ? err.message
          : isBn
            ? 'সরকারি সতর্কতা লোড করা যাচ্ছে না'
            : 'Official alerts temporarily unavailable';
        setAlertsStatus({ loading: false, error: message });
      });

    return () => {
      cancelled = true;
    };
  }, [
    map,
    liveAlertsStatus,
    alertGeoJsonRef,
    alertMemberRepMapRef,
    alertBloomGroupsRef,
    onAlertBloomGroupsUpdated,
    setAlertsList,
    setAlertsOverlay,
    setAlertsStatus,
  ]);

  // Separate SSE subscription for alerts:all (never bundled with news:breaking)
  useEffect(() => {
    if (!hasLiveNewsApi || !sseReady || alertsStatus.unsupported) {
      return;
    }

    const newsService = getNewsService();
    if (!newsService) return;

    return newsService.connectStream({
      channels: ['alerts:all'],
      onAlertUpserted: upsertAlert,
      onAlertExpired: expireAlert,
      onStatusChange: (sseConnected) => setAlertsStatus({ sseConnected }),
    });
  }, [hasLiveNewsApi, sseReady, alertsStatus.unsupported, upsertAlert, expireAlert, setAlertsStatus]);

  /**
   * Clears `selected` on the previously applied representative (when it differs) and
   * applies `selected` on the next one. Handles rep-ID churn after `setData`.
   */
  const applySelectedRepFeatureState = useCallback(
    (targetMap: MapLibreMap, nextRepId: string | null) => {
      if (!targetMap.getSource('alert-pins')) return;
      const prevRepId = lastAppliedSelectedRepIdRef.current;
      if (prevRepId && prevRepId !== nextRepId) {
        try {
          targetMap.setFeatureState(
            { source: 'alert-pins', id: prevRepId },
            { selected: false }
          );
        } catch {
          // Ignore transient source transitions
        }
      }
      if (nextRepId) {
        try {
          targetMap.setFeatureState(
            { source: 'alert-pins', id: nextRepId },
            { selected: true }
          );
        } catch {
          // Ignore if alert is National (not in alert-pins)
        }
      }
      lastAppliedSelectedRepIdRef.current = nextRepId;
    },
    []
  );

  // Sync Selected Alert Pin Feature State & Fly-To (never fly for National alerts with null coords)
  useEffect(() => {
    selectedAlertIdRef.current = selectedAlertId;

    if (!map) {
      if (!selectedAlertId || !alertFlyToCoordinates) {
        lastFlyToRef.current = null;
      }
      return;
    }

    const nextRepId = selectedAlertId
      ? (alertMemberRepMapRef.current.get(selectedAlertId) ?? selectedAlertId)
      : null;
    applySelectedRepFeatureState(map, nextRepId);

    if (!selectedAlertId || !alertFlyToCoordinates) {
      lastFlyToRef.current = null;
      return;
    }

    const [lng, lat] = alertFlyToCoordinates;
    const prevFly = lastFlyToRef.current;
    if (
      prevFly &&
      prevFly.id === selectedAlertId &&
      Math.abs(prevFly.lng - lng) < 1e-6 &&
      Math.abs(prevFly.lat - lat) < 1e-6
    ) {
      return;
    }
    lastFlyToRef.current = { id: selectedAlertId, lng, lat };

    const containerWidth =
      containerRef.current?.clientWidth ||
      (typeof window !== 'undefined' ? window.innerWidth : 1000);
    const containerHeight =
      containerRef.current?.clientHeight ||
      (typeof window !== 'undefined' ? window.innerHeight : 800);

    const padding = computeV2MapPadding({
      ...resolveV2PanelCamera(useMapStore.getState()),
      viewportWidth: containerWidth,
      viewportHeight: containerHeight,
    });

    moveCamera(map, {
      center: alertFlyToCoordinates,
      zoom: Math.max(map.getZoom(), 9.5),
      duration: 900,
      padding,
    });
  }, [
    map,
    containerRef,
    selectedAlertIdRef,
    selectedAlertId,
    alertFlyToCoordinates,
    alertMemberRepMapRef,
    applySelectedRepFeatureState,
  ]);

  // Sync alertsOverlay + National alertsList items -> MapLibre 'alert-pins' source
  useEffect(() => {
    const merged = mergeAlertsOverlayWithNational(alertsOverlay, alertsList);
    const filtered = filterAlertOverlayFeatures(merged, alertFilters);

    if (!filtered || filtered.features.length === 0) {
      alertGeoJsonRef.current = null;
      replaceMemberRepMap(alertMemberRepMapRef, new Map());
      if (alertBloomGroupsRef) {
        alertBloomGroupsRef.current = new Map();
        onAlertBloomGroupsUpdated?.();
      }
      if (!map) return;
      const src = map.getSource('alert-pins') as GeoJSONSource | undefined;
      src?.setData(EMPTY_GEOJSON);
      return;
    }

    const { collection: displayFc, bloomGroups } = prepareAlertPinsAndBlooms(filtered);
    replaceMemberRepMap(
      alertMemberRepMapRef,
      buildMemberRepMap(
      displayFc.features as unknown as readonly {
        id?: string | number;
        properties?: Record<string, unknown>;
      }[]
      )
    );
    alertGeoJsonRef.current = displayFc;
    if (alertBloomGroupsRef) {
      alertBloomGroupsRef.current = bloomGroups;
      onAlertBloomGroupsUpdated?.();
    }

    if (!map) return;
    ensureAlertPinIconsForFeatures(
      map,
      displayFc.features as unknown as readonly {
        properties?: Record<string, unknown> | null;
      }[],
      themeRef.current
    );
    const src = map.getSource('alert-pins') as GeoJSONSource | undefined;
    if (!src) return;

    src.setData(displayFc);
    const selectedId = selectedAlertIdRef.current;
    applySelectedRepFeatureState(
      map,
      selectedId ? (alertMemberRepMapRef.current.get(selectedId) ?? selectedId) : null
    );
  }, [
    map,
    alertsOverlay,
    alertsList,
    alertFilters,
    alertGeoJsonRef,
    alertMemberRepMapRef,
    applySelectedRepFeatureState,
    selectedAlertIdRef,
    alertBloomGroupsRef,
    onAlertBloomGroupsUpdated,
  ]);

  // Sync live alertsList -> district outlines & centroid alert badges (when live API is active)
  useEffect(() => {
    if (!hasLiveNewsApi || !districtsReady) return;
    if (!enrichedGeoJsonRef.current || !districtCentroidsGeoJsonRef.current) return;

    const effectiveAlerts = alertsStatus.unsupported
      ? []
      : filterAlertsList(alertsList, alertFilters);
    const { districts, centroids } = applyOfficialAlertsToDistrictGeoJson(
      enrichedGeoJsonRef.current,
      districtCentroidsGeoJsonRef.current,
      effectiveAlerts
    );

    enrichedGeoJsonRef.current = districts;
    districtCentroidsGeoJsonRef.current = centroids;

    if (map) {
      (map.getSource('bangladesh-districts') as GeoJSONSource | undefined)?.setData(districts);
      (map.getSource('district-centroids') as GeoJSONSource | undefined)?.setData(centroids);
    }
  }, [
    map,
    hasLiveNewsApi,
    districtsReady,
    alertsList,
    alertsStatus.unsupported,
    alertFilters,
    enrichedGeoJsonRef,
    districtCentroidsGeoJsonRef,
  ]);
}
