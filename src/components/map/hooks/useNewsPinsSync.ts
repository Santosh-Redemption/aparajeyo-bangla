'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import {
  getNewsTimeWindow,
  isEpochInNewsWindow,
  type NewsDaySliceFeatureCollection,
} from '@/features/news';
import { getNewsService, isNewsApiError } from '@/services/newsClient';
import { computeV2MapPadding } from '@/lib/mapPadding';
import { useMapStore } from '@/store/useMapStore';
import {
  EMPTY_GEOJSON,
  NEWS_SPIDER_LINES_SOURCE_ID,
  applyNewsCountsToCentroids,
  prepareHybridNewsFeatures,
} from '../layers';

export interface UseNewsPinsSyncParams {
  map: MapLibreMap | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  districtCentroidsGeoJsonRef: React.MutableRefObject<GeoJSON.FeatureCollection | null>;
  newsGeoJsonRef: React.MutableRefObject<NewsDaySliceFeatureCollection | null>;
  newsSpiderLinesRef: React.MutableRefObject<GeoJSON.FeatureCollection | null>;
  selectedNewsIdRef: React.MutableRefObject<string | null>;
  expandedNewsStackKey: string | null;
  setExpandedNewsStackKey: React.Dispatch<React.SetStateAction<string | null>>;
}

/**
 * Synchronizes Contract v2.1 live News pins (`news-pins` GeoJSON source),
 * SSE event stream subscriptions, selected pin fly-to, and 60fps per-district
 * centroid counts against `useMapStore`. When `NEXT_PUBLIC_NEWS_API_BASE_URL`
 * is unset, `getNewsService()` returns null cleanly.
 */
export function useNewsPinsSync({
  map,
  containerRef,
  districtCentroidsGeoJsonRef,
  newsGeoJsonRef,
  newsSpiderLinesRef,
  selectedNewsIdRef,
  expandedNewsStackKey,
  setExpandedNewsStackKey,
}: UseNewsPinsSyncParams) {
  const newsFetchSeqRef = useRef(0);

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
  const panelDetent = useMapStore((s) => s.panel.detent);

  const setNewsDaySlice = useMapStore((s) => s.setNewsDaySlice);
  const setTravelNewsAlertsSlice = useMapStore((s) => s.setTravelNewsAlertsSlice);
  const upsertNewsFeature = useMapStore((s) => s.upsertNewsFeature);
  const removeNewsFeature = useMapStore((s) => s.removeNewsFeature);
  const setNationalClusters = useMapStore((s) => s.setNationalClusters);
  const upsertNationalCluster = useMapStore((s) => s.upsertNationalCluster);
  const setNewsStatus = useMapStore((s) => s.setNewsStatus);

  const languageRef = useRef(language);
  const panelDetentRef = useRef(panelDetent);

  useLayoutEffect(() => {
    languageRef.current = language;
    panelDetentRef.current = panelDetent;
  }, [language, panelDetent]);

  const newsTimeWindow = useMemo(
    () => getNewsTimeWindow(newsDate, newsScrubberMinute),
    [newsDate, newsScrubberMinute]
  );

  // Sync Selected News Pin Feature State & Fly-To
  useEffect(() => {
    const prevId = selectedNewsIdRef.current;
    selectedNewsIdRef.current = selectedNewsPinId;

    if (!map) return;

    if (prevId && prevId !== selectedNewsPinId && map.getSource('news-pins')) {
      try {
        map.setFeatureState({ source: 'news-pins', id: prevId }, { selected: false });
      } catch {
        // Ignore transient cluster transitions
      }
    }

    if (selectedNewsPinId && map.getSource('news-pins')) {
      try {
        map.setFeatureState({ source: 'news-pins', id: selectedNewsPinId }, { selected: true });
      } catch {
        // Ignore if feature is currently inside a cluster
      }
    }

    if (selectedNewsPinId && newsFlyToCoordinates) {
      const containerWidth =
        containerRef.current?.clientWidth ||
        (typeof window !== 'undefined' ? window.innerWidth : 1000);
      const containerHeight =
        containerRef.current?.clientHeight ||
        (typeof window !== 'undefined' ? window.innerHeight : 800);

      const padding = computeV2MapPadding({
        panelOpen: true,
        viewportWidth: containerWidth,
        viewportHeight: containerHeight,
        detent: panelDetentRef.current,
      });

      map.flyTo({
        center: newsFlyToCoordinates,
        zoom: Math.max(map.getZoom(), 11.5),
        duration: 900,
        essential: true,
        padding,
      });
    }
  }, [map, containerRef, selectedNewsIdRef, selectedNewsPinId, newsFlyToCoordinates]);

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

  // Collapse any spiderfied news stack when lens or filters change
  useEffect(() => {
    setExpandedNewsStackKey(null);
  }, [effectiveLens, newsDate, newsScrubberMinute, newsCategories, setExpandedNewsStackKey]);

  // Sync News Day Slice -> 'news-pins' & Per-District Counts
  useEffect(() => {
    const hasLiveNewsApi = getNewsService() !== null;
    const isTravelMode = effectiveLens === 'travel';
    const categorySet = newsCategories.length > 0 ? new Set(newsCategories) : null;

    if (isTravelMode && !travelShowNewsAlerts) {
      newsGeoJsonRef.current = null;
      newsSpiderLinesRef.current = null;
      if (map) {
        (map.getSource('news-pins') as GeoJSONSource | undefined)?.setData(EMPTY_GEOJSON);
        (map.getSource(NEWS_SPIDER_LINES_SOURCE_ID) as GeoJSONSource | undefined)?.setData(
          EMPTY_GEOJSON
        );
      }
      return;
    }

    const activeBaseSlice = isTravelMode
      ? travelNewsAlertsSlice ?? newsDaySlice
      : newsDaySlice;

    if (!activeBaseSlice) {
      newsGeoJsonRef.current = null;
      newsSpiderLinesRef.current = null;
      if (map) {
        (map.getSource('news-pins') as GeoJSONSource | undefined)?.setData(EMPTY_GEOJSON);
        (map.getSource(NEWS_SPIDER_LINES_SOURCE_ID) as GeoJSONSource | undefined)?.setData(
          EMPTY_GEOJSON
        );
      }
      if (!isTravelMode && hasLiveNewsApi && districtCentroidsGeoJsonRef.current) {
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
      return;
    }

    let candidateFeatures = activeBaseSlice.features;
    if (isTravelMode && travelNewsAlertsSlice && newsDaySlice) {
      const seen = new Set(travelNewsAlertsSlice.features.map((f) => f.id));
      const extraFromLive = newsDaySlice.features.filter(
        (f) => f.properties.is_travel_alert && !seen.has(f.id)
      );
      if (extraFromLive.length > 0) {
        candidateFeatures = [...travelNewsAlertsSlice.features, ...extraFromLive];
      }
    }

    const visibleSlice: NewsDaySliceFeatureCollection = {
      ...activeBaseSlice,
      features: candidateFeatures.filter((f) => {
        if (isTravelMode) {
          if (!f.properties.is_travel_alert) return false;
          return isEpochInNewsWindow(f.properties.event_time_epoch, newsTimeWindow);
        }
        if (categorySet && !categorySet.has(f.properties.category)) return false;
        return isEpochInNewsWindow(f.properties.event_time_epoch, newsTimeWindow);
      }),
    };

    const { collection: displaySlice, spiderLines } = prepareHybridNewsFeatures(
      visibleSlice,
      {
        expandedStackKey: expandedNewsStackKey,
        zoom: map?.getZoom() ?? 12,
      }
    );
    newsGeoJsonRef.current = displaySlice;
    newsSpiderLinesRef.current = spiderLines;
    if (map) {
      const newsSrc = map.getSource('news-pins') as GeoJSONSource | undefined;
      if (newsSrc) {
        newsSrc.setData(displaySlice);
        if (selectedNewsIdRef.current) {
          try {
            map.setFeatureState(
              { source: 'news-pins', id: selectedNewsIdRef.current },
              { selected: true }
            );
          } catch {
            // Ignore if inside cluster
          }
        }
      }
      const spiderSrc = map.getSource(NEWS_SPIDER_LINES_SOURCE_ID) as GeoJSONSource | undefined;
      if (spiderSrc) {
        spiderSrc.setData(spiderLines);
      }
    }

    if (!isTravelMode && districtCentroidsGeoJsonRef.current) {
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
  }, [
    map,
    effectiveLens,
    travelShowNewsAlerts,
    travelNewsAlertsSlice,
    newsDaySlice,
    newsCategories,
    newsTimeWindow,
    districtCentroidsGeoJsonRef,
    newsGeoJsonRef,
    newsSpiderLinesRef,
    selectedNewsIdRef,
    expandedNewsStackKey,
  ]);
}
