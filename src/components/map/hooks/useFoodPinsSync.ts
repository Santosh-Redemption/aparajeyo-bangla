'use client';

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { FoodClientErrorCode, FoodPinsFeatureCollection } from '@/features/food';
import { getFoodService, isFoodApiError, subscribeFoodStale } from '@/services/foodClient';
import { computeValidFoodBbox, isValidAdm2Pcode } from '@/lib/foodGeo';
import { computeV2MapPadding } from '@/components/map/sheetPadding';
import { t } from '@/i18n/map';
import { moveCamera } from '@/lib/moveCamera';
import { useMapStore } from '@/store/useMapStore';
import {
  buildMemberRepMap,
  prepareFoodPinsAndBlooms,
  replaceMemberRepMap,
  type FoodBloomGroup,
} from '../layers';

export interface UseFoodPinsSyncParams {
  map: MapLibreMap | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  foodGeoJsonRef: React.MutableRefObject<FoodPinsFeatureCollection | null>;
  selectedFoodIdRef: React.MutableRefObject<string | null>;
  foodBloomGroupsRef?: React.MutableRefObject<Map<string, FoodBloomGroup>>;
  /** Optional shared member-ID -> representative-ID map (defaults to an internal ref). */
  foodMemberRepMapRef?: React.MutableRefObject<Map<string, string>>;
  onFoodBloomGroupsUpdated?: () => void;
}

/**
 * Returns true when `next` represents a new fly-to target compared to `prev` (beyond `eps` degrees).
 */
export function shouldFlyToCoords(
  prev: readonly [number, number] | null,
  next: readonly [number, number] | null,
  eps = 1e-6
): boolean {
  if (!next || !Number.isFinite(next[0]) || !Number.isFinite(next[1])) return false;
  if (!prev) return true;
  return Math.abs(prev[0] - next[0]) >= eps || Math.abs(prev[1] - next[1]) >= eps;
}

/**
 * Keeps the MapLibre `food-pois` source, ranked store list, selected feature-state,
 * and fly-to framing synchronized with the live Food API.
 */
export function useFoodPinsSync({
  map,
  containerRef,
  foodGeoJsonRef,
  selectedFoodIdRef,
  foodBloomGroupsRef,
  foodMemberRepMapRef: externalMemberRepMapRef,
  onFoodBloomGroupsUpdated,
}: UseFoodPinsSyncParams) {
  const foodFetchSeqRef = useRef(0);
  const internalMemberRepMapRef = useRef<Map<string, string>>(new Map());
  const foodMemberRepMapRef = externalMemberRepMapRef ?? internalMemberRepMapRef;
  const lastAppliedSelectedRepIdRef = useRef<string | null>(null);
  const lastFlyToRef = useRef<{ pinId: string; coords: [number, number] } | null>(null);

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
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const foodFlyToCoordinates = useMapStore((s) => s.foodFlyToCoordinates);
  const foodCategories = useMapStore((s) => s.foodCategories);
  const foodHasVideoOnly = useMapStore((s) => s.foodHasVideoOnly);
  const foodSort = useMapStore((s) => s.foodSort);
  const foodDistrictPcode = useMapStore((s) => s.foodDistrictPcode);
  const foodReloadNonce = useMapStore((s) => s.foodReloadNonce);

  const setFoodDistrictPcode = useMapStore((s) => s.setFoodDistrictPcode);
  const clearFoodCategories = useMapStore((s) => s.clearFoodCategories);
  const setFoodPins = useMapStore((s) => s.setFoodPins);
  const setFoodPinsStatus = useMapStore((s) => s.setFoodPinsStatus);
  const setFoodToastMessage = useMapStore((s) => s.setFoodToastMessage);

  /**
   * Clears `selected` on the previously applied representative (when it differs) and
   * applies `selected` on the next one. Handles rep-ID churn after `setData`.
   */
  const applySelectedRepFeatureState = useCallback(
    (targetMap: MapLibreMap, nextRepId: string | null) => {
      if (!targetMap.getSource('food-pois')) return;
      const prevRepId = lastAppliedSelectedRepIdRef.current;
      if (prevRepId && prevRepId !== nextRepId) {
        try {
          targetMap.setFeatureState(
            { source: 'food-pois', id: prevRepId },
            { selected: false }
          );
        } catch {
          // Ignore transient cluster/tile transitions
        }
      }
      if (nextRepId) {
        try {
          targetMap.setFeatureState(
            { source: 'food-pois', id: nextRepId },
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

  // Sync selected Food POI feature-state & camera fly-to
  useEffect(() => {
    selectedFoodIdRef.current = selectedFoodPinId;
    if (!selectedFoodPinId) {
      lastFlyToRef.current = null;
    }

    if (!map) return;

    const nextRepId = selectedFoodPinId
      ? (foodMemberRepMapRef.current.get(selectedFoodPinId) ?? selectedFoodPinId)
      : null;
    applySelectedRepFeatureState(map, nextRepId);

    if (selectedFoodPinId && foodFlyToCoordinates) {
      const prevCoords =
        lastFlyToRef.current?.pinId === selectedFoodPinId
          ? lastFlyToRef.current.coords
          : null;
      if (!shouldFlyToCoords(prevCoords, foodFlyToCoordinates)) {
        return;
      }
      lastFlyToRef.current = {
        pinId: selectedFoodPinId,
        coords: [foodFlyToCoordinates[0], foodFlyToCoordinates[1]],
      };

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
        placeOpen: true,
      });

      moveCamera(map, {
        center: foodFlyToCoordinates,
        zoom: Math.max(map.getZoom(), 14.5),
        duration: 900,
        padding,
      });
    }
  }, [
    map,
    containerRef,
    selectedFoodIdRef,
    selectedFoodPinId,
    foodFlyToCoordinates,
    foodMemberRepMapRef,
    applySelectedRepFeatureState,
  ]);

  // Fetch Food POIs whenever overlay / filters / sort / district / viewport change
  const isFoodOverlayActive = effectiveLens === 'food';

  useEffect(() => {
    if (!isFoodOverlayActive) {
      setFoodPinsStatus({ loading: false });
      return;
    }

    if (!map) return;

    let cancelled = false;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const foodService = getFoodService();

    const activeDistrictPcode = foodDistrictPcode;
    const validDistrictId =
      activeDistrictPcode && isValidAdm2Pcode(activeDistrictPcode)
        ? activeDistrictPcode
        : undefined;

    if (validDistrictId) {
      const currentPins = foodGeoJsonRef.current;
      const hasForeignPins =
        currentPins?.features.some((f) => f.properties.district_id !== validDistrictId) ?? false;
      if (hasForeignPins) {
        const emptyFc = {
          ...currentPins!,
          features: [],
        } as FoodPinsFeatureCollection;
        foodGeoJsonRef.current = emptyFc;
        replaceMemberRepMap(foodMemberRepMapRef, new Map());
        if (foodBloomGroupsRef) {
          foodBloomGroupsRef.current = new Map();
          onFoodBloomGroupsUpdated?.();
        }
        setFoodPins([]);
        (map.getSource('food-pois') as GeoJSONSource | undefined)?.setData(emptyFc);
      }
    }

    const runFetch = async (forceNational = false) => {
      const seq = ++foodFetchSeqRef.current;
      let staleObservedCode: FoodClientErrorCode | null = null;
      setFoodPinsStatus({ loading: true, error: null, staleCode: null });

      const unsubStale = subscribeFoodStale((evt) => {
        staleObservedCode = evt.code;
      });

      const bbox =
        forceNational || validDistrictId
          ? undefined
          : computeValidFoodBbox(map.getBounds()) ?? undefined;
      const activeSort = foodSort !== 'default' ? foodSort : undefined;

      try {
        const fc = await foodService.getFoodPins(
          validDistrictId
            ? {
                districtId: validDistrictId,
                categories: foodCategories.length > 0 ? foodCategories : undefined,
                hasVideo: foodHasVideoOnly ? true : undefined,
                sort: activeSort,
              }
            : {
                bbox,
                categories: foodCategories.length > 0 ? foodCategories : undefined,
                hasVideo: foodHasVideoOnly ? true : undefined,
                sort: activeSort,
              }
        );

        unsubStale();
        if (cancelled || seq !== foodFetchSeqRef.current) return;

        const scopedFc: FoodPinsFeatureCollection = validDistrictId
          ? {
              ...fc,
              features: fc.features.filter(
                (f) =>
                  f.properties.district_id == null ||
                  f.properties.district_id === validDistrictId
              ),
            }
          : fc;

        const { collection: displayFc, bloomGroups } = prepareFoodPinsAndBlooms(scopedFc);
        replaceMemberRepMap(
          foodMemberRepMapRef,
          buildMemberRepMap(
            displayFc.features as unknown as readonly {
              id?: string | number;
              properties?: Record<string, unknown>;
            }[]
          )
        );
        foodGeoJsonRef.current = displayFc;
        setFoodPins(scopedFc.features);
        if (foodBloomGroupsRef) {
          foodBloomGroupsRef.current = bloomGroups;
          onFoodBloomGroupsUpdated?.();
        }
        const src = map.getSource('food-pois') as GeoJSONSource | undefined;
        if (src) {
          src.setData(displayFc);
          const selectedId = selectedFoodIdRef.current;
          applySelectedRepFeatureState(
            map,
            selectedId ? (foodMemberRepMapRef.current.get(selectedId) ?? selectedId) : null
          );
        }

        setFoodPinsStatus({
          loading: false,
          totalCount: fc.metadata.total_count,
          truncated: fc.metadata.truncated,
          featured: !validDistrictId && bbox === undefined,
          datasetVersion: fc.metadata.dataset_version,
          attributionText: fc.metadata.attribution_text,
          error: null,
          staleCode: staleObservedCode,
        });
      } catch (err) {
        unsubStale();
        if (cancelled || seq !== foodFetchSeqRef.current) return;

        // Transient failures keep the existing stacks (and their rep/bloom maps)
        // interactive instead of wiping them into a phantom soft-dim state.
        const lang = languageRef.current;

        if (isFoodApiError(err)) {
          if (err.code === 'INVALID_BBOX' && !forceNational) {
            void runFetch(true);
            return;
          }
          if (err.code === 'INVALID_DISTRICT') {
            setFoodDistrictPcode(null);
            setFoodToastMessage(t('food.toast.invalidDistrict', lang));
            setFoodPinsStatus({ loading: false });
            return;
          }
          if (err.code === 'INVALID_CATEGORY') {
            clearFoodCategories();
            setFoodToastMessage(t('food.toast.invalidCategory', lang));
            setFoodPinsStatus({ loading: false });
            return;
          }
        }

        setFoodPinsStatus({
          loading: false,
          error: {
            code: isFoodApiError(err) ? err.code : 'UPSTREAM_UNAVAILABLE',
            message: t('food.error.unavailable', lang),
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
    foodGeoJsonRef,
    selectedFoodIdRef,
    foodBloomGroupsRef,
    onFoodBloomGroupsUpdated,
    isFoodOverlayActive,
    foodCategories,
    foodHasVideoOnly,
    foodSort,
    foodDistrictPcode,
    foodReloadNonce,
    foodMemberRepMapRef,
    applySelectedRepFeatureState,
    setFoodPins,
    setFoodPinsStatus,
    setFoodDistrictPcode,
    clearFoodCategories,
    setFoodToastMessage,
  ]);
}
