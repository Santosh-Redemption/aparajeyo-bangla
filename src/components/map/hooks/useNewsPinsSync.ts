'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import {
  getNewsTimeWindow,
  isEpochInNewsWindow,
  type NewsDaySliceFeatureCollection,
} from '@/features/news';
import { getNewsService, isNewsApiError } from '@/services/newsClient';
import { computeV2MapPadding } from '@/components/map/sheetPadding';
import { resolveV2PanelCamera } from '@/lib/mapPadding';
import { moveCamera } from '@/lib/moveCamera';
import { useMapStore } from '@/store/useMapStore';
import {
  EMPTY_GEOJSON,
  applyNewsCountsToCentroids,
  applyNewsCountsToDistricts,
  buildColocatedMemberRepMap,
  prepareNewsPinsAndBlooms,
  replaceMemberRepMap,
  type NewsBloomGroup,
} from '../layers';
import { resolveNewsCategory } from '../newsIcons';

export interface UseNewsPinsSyncParams {
  map: MapLibreMap | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  enrichedGeoJsonRef: React.MutableRefObject<GeoJSON.FeatureCollection | null>;
  districtCentroidsGeoJsonRef: React.MutableRefObject<GeoJSON.FeatureCollection | null>;
  newsGeoJsonRef: React.MutableRefObject<NewsDaySliceFeatureCollection | null>;
  newsBloomGroupsRef?: React.MutableRefObject<Map<string, NewsBloomGroup>>;
  onBloomGroupsUpdated?: () => void;
  /** Optional shared member-ID -> representative-ID map (defaults to an internal ref). */
  newsMemberRepMapRef?: React.MutableRefObject<Map<string, string>>;
  selectedNewsIdRef: React.MutableRefObject<string | null>;
  districtsReady: boolean;
}

/**
 * Synchronizes Contract v2.1 live News pins (`news-pins` GeoJSON source),
 * SSE event stream subscriptions, selected pin fly-to, and 60fps per-district
 * centroid/polygon counts against `useMapStore`. When `NEXT_PUBLIC_NEWS_API_BASE_URL`
 * is unset, `getNewsService()` returns null cleanly.
 */
export function useNewsPinsSync({
  map,
  containerRef,
  enrichedGeoJsonRef,
  districtCentroidsGeoJsonRef,
  newsGeoJsonRef,
  newsBloomGroupsRef,
  onBloomGroupsUpdated,
  newsMemberRepMapRef,
  selectedNewsIdRef,
  districtsReady,
}: UseNewsPinsSyncParams) {
  const newsFetchSeqRef = useRef(0);
  const internalMemberRepMapRef = useRef<Map<string, string>>(new Map());
  const colocatedMemberRepMapRef = newsMemberRepMapRef ?? internalMemberRepMapRef;
  const lastAppliedSelectedRepIdRef = useRef<string | null>(null);
  const lastFlyToCoordsRef = useRef<[number, number] | null>(null);

  const language = useMapStore((s) => s.language);
  const lens = useMapStore((s) => s.lens);
  const previewLens = useMapStore((s) => s.previewLens);
  const effectiveLens = previewLens ?? lens;
  const selectedNewsPinId = useMapStore((s) => s.selectedNewsPinId);
  const newsFlyToCoordinates = useMapStore((s) => s.newsFlyToCoordinates);
  const newsDate = useMapStore((s) => s.newsDate);
  const newsScrubberMinute = useMapStore((s) => s.newsScrubberMinute);
  const newsCategories = useMapStore((s) => s.newsCategories);
  const newsDaySlice = useMapStore((s) => s.newsDaySlice);
  const travelShowNewsAlerts = useMapStore((s) => s.travelShowNewsAlerts);
  const travelNewsAlertsSlice = useMapStore((s) => s.travelNewsAlertsSlice);
  const panelOpen = useMapStore((s) => s.panel.open);
  const panelSection = useMapStore((s) => s.panel.section);

  const setNewsDaySlice = useMapStore((s) => s.setNewsDaySlice);
  const setTravelNewsAlertsSlice = useMapStore((s) => s.setTravelNewsAlertsSlice);
  const upsertNewsFeature = useMapStore((s) => s.upsertNewsFeature);
  const removeNewsFeature = useMapStore((s) => s.removeNewsFeature);
  const setNationalClusters = useMapStore((s) => s.setNationalClusters);
  const upsertNationalCluster = useMapStore((s) => s.upsertNationalCluster);
  const setNewsStatus = useMapStore((s) => s.setNewsStatus);

  const languageRef = useRef(language);

  useLayoutEffect(() => {
    languageRef.current = language;
  }, [language]);

  const newsTimeWindow = useMemo(
    () => getNewsTimeWindow(newsDate, newsScrubberMinute),
    [newsDate, newsScrubberMinute]
  );

  /**
   * Clears `selected` on the previously applied representative (when it differs) and
   * applies `selected` on the next one. Handles rep-ID churn after `setData`.
   */
  const applySelectedRepFeatureState = useCallback(
    (targetMap: MapLibreMap, nextRepId: string | null) => {
      if (!targetMap.getSource('news-pins')) return;
      const prevRepId = lastAppliedSelectedRepIdRef.current;
      if (prevRepId && prevRepId !== nextRepId) {
        try {
          targetMap.setFeatureState(
            { source: 'news-pins', id: prevRepId },
            { selected: false }
          );
        } catch {
          // Ignore transient cluster transitions
        }
      }
      if (nextRepId) {
        try {
          targetMap.setFeatureState(
            { source: 'news-pins', id: nextRepId },
            { selected: true }
          );
        } catch {
          // Ignore if feature is currently inside a cluster
        }
      }
      lastAppliedSelectedRepIdRef.current = nextRepId;
    },
    []
  );

  // Sync Selected News Pin Feature State & Fly-To
  useEffect(() => {
    selectedNewsIdRef.current = selectedNewsPinId;

    if (!selectedNewsPinId) {
      lastFlyToCoordsRef.current = null;
    }

    if (!map) return;

    const nextRepId = selectedNewsPinId
      ? (colocatedMemberRepMapRef.current.get(selectedNewsPinId) ?? selectedNewsPinId)
      : null;
    applySelectedRepFeatureState(map, nextRepId);

    if (selectedNewsPinId && newsFlyToCoordinates) {
      const lastCoords = lastFlyToCoordsRef.current;
      if (
        lastCoords &&
        Math.abs(lastCoords[0] - newsFlyToCoordinates[0]) < 1e-6 &&
        Math.abs(lastCoords[1] - newsFlyToCoordinates[1]) < 1e-6
      ) {
        return;
      }
      lastFlyToCoordsRef.current = [newsFlyToCoordinates[0], newsFlyToCoordinates[1]];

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
        center: newsFlyToCoordinates,
        zoom: Math.max(map.getZoom(), 11.5),
        duration: 900,
        padding,
      });
    }
  }, [
    map,
    containerRef,
    selectedNewsIdRef,
    selectedNewsPinId,
    newsFlyToCoordinates,
    colocatedMemberRepMapRef,
    applySelectedRepFeatureState,
  ]);

  // Fetch Live News Day Slice & National Clusters when News lens or District News tab is active
  const isNewsOverlayActive = effectiveLens === 'news';
  const isTravelAlertsOverlayActive = effectiveLens === 'travel' && travelShowNewsAlerts;
  const shouldFetchNews = isNewsOverlayActive || (panelOpen && panelSection === 'news');

  useEffect(() => {
    if (!isTravelAlertsOverlayActive) return;
    const newsService = getNewsService();
    if (!newsService) return;

    let cancelled = false;
    newsService
      .getDaySlice(newsDate, { travelAlertsOnly: true })
      .then((slice) => {
        if (!cancelled) {
          setTravelNewsAlertsSlice(slice);
        }
      })
      .catch(() => {
        // Non-blocking: co-rendered News travel alerts fail silently when News API is unreachable
      });

    return () => {
      cancelled = true;
    };
  }, [isTravelAlertsOverlayActive, newsDate, setTravelNewsAlertsSlice]);

  useEffect(() => {
    if (!shouldFetchNews) {
      setNewsStatus({ loading: false });
      return;
    }

    const newsService = getNewsService();
    if (!newsService) return;

    let cancelled = false;
    const seq = ++newsFetchSeqRef.current;
    setNewsStatus({ loading: true, error: null });

    Promise.all([
      newsService.getDaySlice(newsDate),
      newsService.getNationalClusters(newsDate),
    ])
      .then(([daySlice, nationalResp]) => {
        if (cancelled || seq !== newsFetchSeqRef.current) return;
        setNewsDaySlice(daySlice);
        setNationalClusters(nationalResp.items);
        setNewsStatus({ loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled || seq !== newsFetchSeqRef.current) return;
        const isBn = languageRef.current === 'bn';
        const message = isNewsApiError(err)
          ? err.message
          : isBn
            ? 'লাইভ সংবাদ ফিড লোড করা যাচ্ছে না'
            : 'Live news feed temporarily unavailable';
        setNewsStatus({ loading: false, error: message });
      });

    return () => {
      cancelled = true;
    };
  }, [shouldFetchNews, newsDate, setNationalClusters, setNewsDaySlice, setNewsStatus]);

  // Live SSE Subscription while News Overlay or Travel Alerts Co-Rendering is Active
  const shouldStreamNews = isNewsOverlayActive || isTravelAlertsOverlayActive;
  useEffect(() => {
    if (!shouldStreamNews) {
      setNewsStatus({ sseConnected: false });
      return;
    }

    const newsService = getNewsService();
    if (!newsService) return;

    return newsService.connectStream({
      channels: ['news:breaking'],
      onUpserted: upsertNewsFeature,
      onNationalUpserted: upsertNationalCluster,
      onRemoved: removeNewsFeature,
      onStatusChange: (sseConnected) => setNewsStatus({ sseConnected }),
    });
  }, [
    shouldStreamNews,
    upsertNewsFeature,
    upsertNationalCluster,
    removeNewsFeature,
    setNewsStatus,
  ]);

  // Sync News Day Slice -> 'news-pins' & Per-District Counts
  useEffect(() => {
    const hasLiveNewsApi = getNewsService() !== null;
    const isTravelMode = effectiveLens === 'travel';
    const categorySet = newsCategories.length > 0 ? new Set(newsCategories) : null;

    if (isTravelMode && !travelShowNewsAlerts) {
      newsGeoJsonRef.current = null;
      replaceMemberRepMap(colocatedMemberRepMapRef, new Map());
      if (newsBloomGroupsRef) {
        newsBloomGroupsRef.current = new Map();
        onBloomGroupsUpdated?.();
      }
      if (map) {
        (map.getSource('news-pins') as GeoJSONSource | undefined)?.setData(EMPTY_GEOJSON);
      }
      return;
    }

    const activeBaseSlice = isTravelMode
      ? travelNewsAlertsSlice ?? newsDaySlice
      : newsDaySlice;

    if (!activeBaseSlice) {
      newsGeoJsonRef.current = null;
      replaceMemberRepMap(colocatedMemberRepMapRef, new Map());
      if (newsBloomGroupsRef) {
        newsBloomGroupsRef.current = new Map();
        onBloomGroupsUpdated?.();
      }
      if (map) {
        (map.getSource('news-pins') as GeoJSONSource | undefined)?.setData(EMPTY_GEOJSON);
      }
      if (!isTravelMode && hasLiveNewsApi && districtsReady) {
        if (districtCentroidsGeoJsonRef.current) {
          const clearedCentroids = applyNewsCountsToCentroids(
            districtCentroidsGeoJsonRef.current,
            null,
            newsTimeWindow
          );
          districtCentroidsGeoJsonRef.current = clearedCentroids;
          if (map) {
            (map.getSource('district-centroids') as GeoJSONSource | undefined)?.setData(
              clearedCentroids
            );
          }
        }
        if (enrichedGeoJsonRef.current) {
          const clearedDistricts = applyNewsCountsToDistricts(
            enrichedGeoJsonRef.current,
            null,
            newsTimeWindow
          );
          enrichedGeoJsonRef.current = clearedDistricts;
          if (map) {
            (map.getSource('bangladesh-districts') as GeoJSONSource | undefined)?.setData(
              clearedDistricts
            );
          }
        }
      }
      return;
    }

    let candidateFeatures = activeBaseSlice.features;
    if (isTravelMode && travelNewsAlertsSlice && newsDaySlice) {
      const mergedById = new Map<string, NewsDaySliceFeatureCollection['features'][number]>();
      for (const f of travelNewsAlertsSlice.features) {
        mergedById.set(f.id, f);
      }
      for (const f of newsDaySlice.features) {
        if (f.properties.is_travel_alert) {
          mergedById.set(f.id, f);
        }
      }
      candidateFeatures = Array.from(mergedById.values());
    }

    const visibleSlice: NewsDaySliceFeatureCollection = {
      ...activeBaseSlice,
      features: candidateFeatures.filter((f) => {
        if ((f.properties.location_precision as string) === 'National') return false;
        if (isTravelMode) {
          return Boolean(f.properties.is_travel_alert);
        }
        if (categorySet && !categorySet.has(resolveNewsCategory(f.properties.category))) return false;
        return isEpochInNewsWindow(f.properties.event_time_epoch, newsTimeWindow);
      }),
    };

    const { collection: displaySlice, bloomGroups } = prepareNewsPinsAndBlooms(visibleSlice);
    replaceMemberRepMap(colocatedMemberRepMapRef, buildColocatedMemberRepMap(displaySlice));
    newsGeoJsonRef.current = displaySlice;
    if (newsBloomGroupsRef) {
      newsBloomGroupsRef.current = bloomGroups;
      onBloomGroupsUpdated?.();
    }
    if (map) {
      const newsSrc = map.getSource('news-pins') as GeoJSONSource | undefined;
      if (newsSrc) {
        newsSrc.setData(displaySlice);
        const selectedId = selectedNewsIdRef.current;
        applySelectedRepFeatureState(
          map,
          selectedId ? (colocatedMemberRepMapRef.current.get(selectedId) ?? selectedId) : null
        );
      }
    }

    if (!isTravelMode && districtsReady) {
      if (districtCentroidsGeoJsonRef.current) {
        const updatedCentroids = applyNewsCountsToCentroids(
          districtCentroidsGeoJsonRef.current,
          visibleSlice,
          newsTimeWindow
        );
        districtCentroidsGeoJsonRef.current = updatedCentroids;
        if (map) {
          (map.getSource('district-centroids') as GeoJSONSource | undefined)?.setData(
            updatedCentroids
          );
        }
      }
      if (enrichedGeoJsonRef.current) {
        const updatedDistricts = applyNewsCountsToDistricts(
          enrichedGeoJsonRef.current,
          visibleSlice,
          newsTimeWindow
        );
        enrichedGeoJsonRef.current = updatedDistricts;
        if (map) {
          (map.getSource('bangladesh-districts') as GeoJSONSource | undefined)?.setData(
            updatedDistricts
          );
        }
      }
    }
  }, [
    map,
    effectiveLens,
    travelShowNewsAlerts,
    travelNewsAlertsSlice,
    newsDaySlice,
    newsCategories,
    newsTimeWindow,
    enrichedGeoJsonRef,
    districtCentroidsGeoJsonRef,
    newsGeoJsonRef,
    newsBloomGroupsRef,
    onBloomGroupsUpdated,
    selectedNewsIdRef,
    districtsReady,
    colocatedMemberRepMapRef,
    applySelectedRepFeatureState,
  ]);
}
