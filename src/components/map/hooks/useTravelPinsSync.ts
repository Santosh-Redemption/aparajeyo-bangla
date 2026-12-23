'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type {
  TravelClientErrorCode,
  TravelPinsFeatureCollection,
} from '@/features/travel';
import {
  getTravelService,
  isTravelServiceError,
  subscribeTravelStale,
} from '@/services/travelClient';
import { isValidAdm2Pcode } from '@/lib/foodGeo';
import { computeValidTravelBbox } from '@/lib/travelMeta';
import { computeV2MapPadding } from '@/components/map/sheetPadding';
import { t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import {
  buildMemberRepMap,
  buildTravelBloomGroups,
  prepareAdaptiveDensityTravelFeatures,
  type TravelBloomGroup,
} from '../layers';

export interface UseTravelPinsSyncParams {
  map: MapLibreMap | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  travelGeoJsonRef: React.MutableRefObject<TravelPinsFeatureCollection | null>;
  selectedTravelIdRef: React.MutableRefObject<string | null>;
  travelBloomGroupsRef?: React.MutableRefObject<Map<string, TravelBloomGroup>>;
  onTravelBloomGroupsUpdated?: () => void;
}

/**
 * Keeps the MapLibre `travel-pois` source, ranked store list, selected feature-state,
 * and fly-to framing synchronized with the live Travel API (`@/features/travel`).
 */
export function useTravelPinsSync({
  map,
  containerRef,
  travelGeoJsonRef,
  selectedTravelIdRef,
  travelBloomGroupsRef,
  onTravelBloomGroupsUpdated,
}: UseTravelPinsSyncParams) {
  const travelFetchSeqRef = useRef(0);
  const travelMemberRepMapRef = useRef<Map<string, string>>(new Map());

  const language = useMapStore((s) => s.language);
  const panelDetent = useMapStore((s) => s.panel.detent);
  const languageRef = useRef(language);
  const panelDetentRef = useRef(panelDetent);
  useLayoutEffect(() => {
    languageRef.current = language;
    panelDetentRef.current = panelDetent;
  }, [language, panelDetent]);

  const lens = useMapStore((s) => s.lens);
  const previewLens = useMapStore((s) => s.previewLens);
  const effectiveLens = previewLens ?? lens;
  const selectedTravelPinId = useMapStore((s) => s.selectedTravelPinId);
  const travelFlyToCoordinates = useMapStore((s) => s.travelFlyToCoordinates);
  const travelCategories = useMapStore((s) => s.travelCategories);
  const travelSeasons = useMapStore((s) => s.travelSeasons);
  const travelHasVideoOnly = useMapStore((s) => s.travelHasVideoOnly);
  const travelSort = useMapStore((s) => s.travelSort);
  const travelDistrictPcode = useMapStore((s) => s.travelDistrictPcode);
  const travelReloadNonce = useMapStore((s) => s.travelReloadNonce);

  const setTravelDistrictPcode = useMapStore((s) => s.setTravelDistrictPcode);
  const clearTravelCategories = useMapStore((s) => s.clearTravelCategories);
  const clearTravelSeasons = useMapStore((s) => s.clearTravelSeasons);
  const setTravelPins = useMapStore((s) => s.setTravelPins);
  const setTravelPinsStatus = useMapStore((s) => s.setTravelPinsStatus);
  const setFoodToastMessage = useMapStore((s) => s.setFoodToastMessage);

  // Sync selected Travel POI feature-state & camera fly-to
  useEffect(() => {
    const prevId = selectedTravelIdRef.current;
    selectedTravelIdRef.current = selectedTravelPinId;

    if (!map) return;

    const resolveRepId = (id: string) => travelMemberRepMapRef.current.get(id) ?? id;
    const prevRepId = prevId ? resolveRepId(prevId) : null;
    const nextRepId = selectedTravelPinId ? resolveRepId(selectedTravelPinId) : null;

    if (prevRepId && prevRepId !== nextRepId && map.getSource('travel-pois')) {
      try {
        map.setFeatureState({ source: 'travel-pois', id: prevRepId }, { selected: false });
      } catch {
        // Ignore transient cluster/tile transitions
      }
    }

    if (nextRepId && map.getSource('travel-pois')) {
      try {
        map.setFeatureState(
          { source: 'travel-pois', id: nextRepId },
          { selected: true }
        );
      } catch {
        // Ignore if feature is currently inside a cluster
      }
    }

    if (selectedTravelPinId && travelFlyToCoordinates) {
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

      const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (reducedMotion) {
        map.jumpTo({
          center: travelFlyToCoordinates,
          zoom: Math.max(map.getZoom(), 13.5),
          padding,
        });
      } else {
        map.flyTo({
          center: travelFlyToCoordinates,
          zoom: Math.max(map.getZoom(), 13.5),
          duration: 800,
          essential: true,
          padding,
        });
      }
    }
  }, [map, containerRef, selectedTravelIdRef, selectedTravelPinId, travelFlyToCoordinates]);

  // Fetch Travel POIs whenever lens / filters / sort / district / viewport change
  const isTravelOverlayActive = effectiveLens === 'travel';

  useEffect(() => {
    if (!isTravelOverlayActive) {
      setTravelPinsStatus({ loading: false });
      return;
    }

    if (!map) return;

    let cancelled = false;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const travelService = getTravelService();

    const validDistrictId =
      travelDistrictPcode && isValidAdm2Pcode(travelDistrictPcode)
        ? travelDistrictPcode
        : undefined;

    if (validDistrictId) {
      const currentPins = travelGeoJsonRef.current;
      const hasForeignPins =
        currentPins?.features.some((f) => f.properties.district_id !== validDistrictId) ??
        false;
      if (hasForeignPins) {
        const emptyFc = {
          ...currentPins!,
          features: [],
        } as TravelPinsFeatureCollection;
        travelGeoJsonRef.current = emptyFc;
        travelMemberRepMapRef.current = new Map();
        if (travelBloomGroupsRef) {
          travelBloomGroupsRef.current = new Map();
          onTravelBloomGroupsUpdated?.();
        }
        setTravelPins([]);
        (map.getSource('travel-pois') as GeoJSONSource | undefined)?.setData(emptyFc);
      }
    }

    const runFetch = async (forceNational = false) => {
      const seq = ++travelFetchSeqRef.current;
      let staleObservedCode: TravelClientErrorCode | null = null;
      setTravelPinsStatus({ loading: true, error: null, staleCode: null });

      const unsubStale = subscribeTravelStale((evt) => {
        staleObservedCode = evt.code;
      });

      const bbox =
        forceNational || validDistrictId
          ? undefined
          : computeValidTravelBbox(map.getBounds()) ?? undefined;
      const activeSort = travelSort !== 'default' ? travelSort : undefined;

      try {
        const fc = await travelService.getTravelPins(
          validDistrictId
            ? {
                districtId: validDistrictId,
                categories: travelCategories.length > 0 ? travelCategories : undefined,
                seasons: travelSeasons.length > 0 ? travelSeasons : undefined,
                hasVideo: travelHasVideoOnly ? true : undefined,
                sort: activeSort,
              }
            : {
                bbox,
                categories: travelCategories.length > 0 ? travelCategories : undefined,
                seasons: travelSeasons.length > 0 ? travelSeasons : undefined,
                hasVideo: travelHasVideoOnly ? true : undefined,
                sort: activeSort,
              }
        );

        unsubStale();
        if (cancelled || seq !== travelFetchSeqRef.current) return;

        const scopedFc: TravelPinsFeatureCollection = validDistrictId
          ? {
              ...fc,
              features: fc.features.filter(
                (f) =>
                  f.properties.district_id == null ||
                  f.properties.district_id === validDistrictId
              ),
            }
          : fc;

        const displayFc = prepareAdaptiveDensityTravelFeatures(scopedFc);
        travelMemberRepMapRef.current = buildMemberRepMap(
          displayFc.features as unknown as readonly {
            id?: string | number;
            properties?: Record<string, unknown>;
          }[]
        );
        travelGeoJsonRef.current = displayFc;
        setTravelPins(scopedFc.features);
        if (travelBloomGroupsRef) {
          travelBloomGroupsRef.current = buildTravelBloomGroups(scopedFc);
          onTravelBloomGroupsUpdated?.();
        }
        const src = map.getSource('travel-pois') as GeoJSONSource | undefined;
        if (src) {
          src.setData(displayFc);
          if (selectedTravelIdRef.current) {
            const repId =
              travelMemberRepMapRef.current.get(selectedTravelIdRef.current) ??
              selectedTravelIdRef.current;
            try {
              map.setFeatureState(
                { source: 'travel-pois', id: repId },
                { selected: true }
              );
            } catch {
              // Ignore if outside cluster range
            }
          }
        }

        setTravelPinsStatus({
          loading: false,
          totalCount: fc.metadata.total_count,
          truncated: fc.metadata.truncated,
          datasetVersion: fc.metadata.dataset_version,
          attributionText: fc.metadata.attribution_text,
          error: null,
          staleCode: staleObservedCode,
        });
      } catch (err) {
        unsubStale();
        if (cancelled || seq !== travelFetchSeqRef.current) return;

        travelMemberRepMapRef.current = new Map();
        if (travelBloomGroupsRef) {
          travelBloomGroupsRef.current = new Map();
          onTravelBloomGroupsUpdated?.();
        }

        const lang = languageRef.current;

        if (isTravelServiceError(err)) {
          if (err.code === 'INVALID_BBOX' && !forceNational) {
            void runFetch(true);
            return;
          }
          if (err.code === 'INVALID_DISTRICT') {
            setTravelDistrictPcode(null);
            setFoodToastMessage(t('travel.toast.invalidDistrict', lang));
            setTravelPinsStatus({ loading: false });
            return;
          }
          if (err.code === 'INVALID_CATEGORY') {
            clearTravelCategories();
            setFoodToastMessage(t('travel.toast.invalidCategory', lang));
            setTravelPinsStatus({ loading: false });
            return;
          }
          if (err.code === 'INVALID_SEASON') {
            clearTravelSeasons();
            setFoodToastMessage(t('travel.toast.invalidSeason', lang));
            setTravelPinsStatus({ loading: false });
            return;
          }
        }

        setTravelPinsStatus({
          loading: false,
          error: {
            code: isTravelServiceError(err) ? err.code : 'UPSTREAM_UNAVAILABLE',
            message: t('travel.error.unavailable', lang),
          },
        });
      }
    };

    void runFetch(false);

    const handleMoveEnd = () => {
      if (validDistrictId) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void runFetch(false);
      }, 250);
    };

    map.on('moveend', handleMoveEnd);

    return () => {
      cancelled = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      map.off('moveend', handleMoveEnd);
    };
  }, [
    map,
    travelGeoJsonRef,
    selectedTravelIdRef,
    travelBloomGroupsRef,
    onTravelBloomGroupsUpdated,
    isTravelOverlayActive,
    travelCategories,
    travelSeasons,
    travelHasVideoOnly,
    travelSort,
    travelDistrictPcode,
    travelReloadNonce,
    setTravelPins,
    setTravelPinsStatus,
    setTravelDistrictPcode,
    clearTravelCategories,
    clearTravelSeasons,
    setFoodToastMessage,
  ]);
}
