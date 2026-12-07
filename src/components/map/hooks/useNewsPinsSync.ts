'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import {
  bstDateMinuteToEpoch,
  type NewsDaySliceFeatureCollection,
} from '@/features/news';
import { getNewsService, isNewsApiError } from '@/services/newsClient';
import { computeV2MapPadding } from '@/lib/mapPadding';
import { useMapStore } from '@/store/useMapStore';
import { useMapUiVersionContext } from '../MapContext';
import { EMPTY_GEOJSON, applyNewsCountsToCentroids } from '../layers';

export interface UseNewsPinsSyncParams {
  map: MapLibreMap | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  districtCentroidsGeoJsonRef: React.MutableRefObject<GeoJSON.FeatureCollection | null>;
  newsGeoJsonRef: React.MutableRefObject<NewsDaySliceFeatureCollection | null>;
  selectedNewsIdRef: React.MutableRefObject<string | null>;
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
  selectedNewsIdRef,
}: UseNewsPinsSyncParams) {
  const newsFetchSeqRef = useRef(0);

  const language = useMapStore((s) => s.language);
  const activeLayers = useMapStore((s) => s.activeLayers);
  const selectedNewsPinId = useMapStore((s) => s.selectedNewsPinId);
  const newsFlyToCoordinates = useMapStore((s) => s.newsFlyToCoordinates);
  const newsDate = useMapStore((s) => s.newsDate);
  const newsScrubberMinute = useMapStore((s) => s.newsScrubberMinute);
  const newsCategories = useMapStore((s) => s.newsCategories);
  const newsDaySlice = useMapStore((s) => s.newsDaySlice);
  const isDrawerOpen = useMapStore((s) => s.isDrawerOpen);
  const panelDetent = useMapStore((s) => s.panel.detent);
  const uiVersion = useMapUiVersionContext();

  const setNewsDaySlice = useMapStore((s) => s.setNewsDaySlice);
  const upsertNewsFeature = useMapStore((s) => s.upsertNewsFeature);
  const removeNewsFeature = useMapStore((s) => s.removeNewsFeature);
  const setNationalClusters = useMapStore((s) => s.setNationalClusters);
  const upsertNationalCluster = useMapStore((s) => s.upsertNationalCluster);
  const setNewsStatus = useMapStore((s) => s.setNewsStatus);

  const languageRef = useRef(language);
  const uiVersionRef = useRef(uiVersion);
  const isDrawerOpenRef = useRef(isDrawerOpen);
  const panelDetentRef = useRef(panelDetent);

  useLayoutEffect(() => {
    languageRef.current = language;
    uiVersionRef.current = uiVersion;
    isDrawerOpenRef.current = isDrawerOpen;
    panelDetentRef.current = panelDetent;
  }, [language, uiVersion, isDrawerOpen, panelDetent]);

  const scrubberEpoch =
    newsScrubberMinute !== null ? bstDateMinuteToEpoch(newsDate, newsScrubberMinute) : null;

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
      const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;

      const padding =
        uiVersionRef.current === 'v2'
          ? computeV2MapPadding({
              panelOpen: true,
              viewportWidth: containerWidth,
              viewportHeight: containerHeight,
              detent: panelDetentRef.current,
            })
          : {
              top: 80,
              bottom: 80,
              left: 80,
              right: isDesktop ? Math.min(440, Math.floor(containerWidth * 0.4)) : 40,
            };

      map.flyTo({
        center: newsFlyToCoordinates,
        zoom: Math.max(map.getZoom(), 11.5),
        duration: 900,
        essential: true,
        padding,
      });
    }
  }, [map, containerRef, selectedNewsIdRef, selectedNewsPinId, newsFlyToCoordinates]);

  // Fetch Live News Day Slice & National Clusters
  const isNewsOverlayActive = activeLayers.has('news');

  useEffect(() => {
    if (!isNewsOverlayActive) {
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
  }, [isNewsOverlayActive, newsDate, setNationalClusters, setNewsDaySlice, setNewsStatus]);

  // Live SSE Subscription while News Overlay is Active
  useEffect(() => {
    if (!isNewsOverlayActive) {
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
    isNewsOverlayActive,
    upsertNewsFeature,
    upsertNationalCluster,
    removeNewsFeature,
    setNewsStatus,
  ]);

  // Sync News Day Slice -> 'news-pins' & Per-District Counts
  useEffect(() => {
    const hasLiveNewsApi = getNewsService() !== null;
    const categorySet = newsCategories.length > 0 ? new Set(newsCategories) : null;

    if (!newsDaySlice) {
      newsGeoJsonRef.current = null;
      if (map) {
        (map.getSource('news-pins') as GeoJSONSource | undefined)?.setData(EMPTY_GEOJSON);
      }
      if (hasLiveNewsApi && districtCentroidsGeoJsonRef.current) {
        const clearedCentroids = applyNewsCountsToCentroids(
          districtCentroidsGeoJsonRef.current,
          null,
          scrubberEpoch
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

    const categoryFiltered: NewsDaySliceFeatureCollection = categorySet
      ? {
          ...newsDaySlice,
          features: newsDaySlice.features.filter((f) => categorySet.has(f.properties.category)),
        }
      : newsDaySlice;

    newsGeoJsonRef.current = categoryFiltered;
    if (map) {
      const newsSrc = map.getSource('news-pins') as GeoJSONSource | undefined;
      if (newsSrc) {
        newsSrc.setData(categoryFiltered);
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
    }

    if (districtCentroidsGeoJsonRef.current) {
      const updatedCentroids = applyNewsCountsToCentroids(
        districtCentroidsGeoJsonRef.current,
        categoryFiltered,
        scrubberEpoch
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
    newsDaySlice,
    newsCategories,
    scrubberEpoch,
    districtCentroidsGeoJsonRef,
    newsGeoJsonRef,
    selectedNewsIdRef,
  ]);
}
