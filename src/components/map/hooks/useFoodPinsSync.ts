'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { FoodClientErrorCode, FoodPinsFeatureCollection } from '@/features/food';
import { getFoodService, isFoodApiError, subscribeFoodStale } from '@/services/foodClient';
import { computeValidFoodBbox, isValidAdm2Pcode } from '@/lib/foodGeo';
import { computeV2MapPadding } from '@/lib/mapPadding';
import { t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { useMapUiVersionContext } from '../MapContext';

export interface UseFoodPinsSyncParams {
  map: MapLibreMap | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  foodGeoJsonRef: React.MutableRefObject<FoodPinsFeatureCollection | null>;
  selectedFoodIdRef: React.MutableRefObject<string | null>;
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
}: UseFoodPinsSyncParams) {
  const foodFetchSeqRef = useRef(0);

  const language = useMapStore((s) => s.language);
  const panelDetent = useMapStore((s) => s.panel.detent);
  const uiVersion = useMapUiVersionContext();
  const languageRef = useRef(language);
  const panelDetentRef = useRef(panelDetent);
  const uiVersionRef = useRef(uiVersion);
  useLayoutEffect(() => {
    languageRef.current = language;
    panelDetentRef.current = panelDetent;
    uiVersionRef.current = uiVersion;
  }, [language, panelDetent, uiVersion]);

  const activeLayers = useMapStore((s) => s.activeLayers);
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const foodFlyToCoordinates = useMapStore((s) => s.foodFlyToCoordinates);
  const foodCategories = useMapStore((s) => s.foodCategories);
  const foodHasVideoOnly = useMapStore((s) => s.foodHasVideoOnly);
  const foodSort = useMapStore((s) => s.foodSort);
  const selectedDistrictPcode = useMapStore((s) => s.selectedDistrictPcode);
  const foodDistrictPcode = useMapStore((s) => s.foodDistrictPcode);
  const foodReloadNonce = useMapStore((s) => s.foodReloadNonce);

  const selectDistrictByPcode = useMapStore((s) => s.selectDistrictByPcode);
  const setFoodDistrictPcode = useMapStore((s) => s.setFoodDistrictPcode);
  const clearFoodCategories = useMapStore((s) => s.clearFoodCategories);
  const setFoodPins = useMapStore((s) => s.setFoodPins);
  const setFoodPinsStatus = useMapStore((s) => s.setFoodPinsStatus);
  const setFoodToastMessage = useMapStore((s) => s.setFoodToastMessage);

  // Sync selected Food POI feature-state & camera fly-to
  useEffect(() => {
    const prevId = selectedFoodIdRef.current;
    selectedFoodIdRef.current = selectedFoodPinId;

    if (!map) return;

    if (prevId && prevId !== selectedFoodPinId && map.getSource('food-pois')) {
      try {
        map.setFeatureState({ source: 'food-pois', id: prevId }, { selected: false });
      } catch {
        // Ignore transient cluster/tile transitions
      }
    }

    if (selectedFoodPinId && map.getSource('food-pois')) {
      try {
        map.setFeatureState(
          { source: 'food-pois', id: selectedFoodPinId },
          { selected: true }
        );
      } catch {
        // Ignore if feature is currently inside a cluster
      }
    }

    if (selectedFoodPinId && foodFlyToCoordinates) {
      const containerWidth =
        containerRef.current?.clientWidth ||
        (typeof window !== 'undefined' ? window.innerWidth : 1000);
      const containerHeight =
        containerRef.current?.clientHeight ||
        (typeof window !== 'undefined' ? window.innerHeight : 800);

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
              bottom: 40,
              left: 80,
              right:
                typeof window !== 'undefined' && window.innerWidth >= 768
                  ? Math.min(440, Math.floor(containerWidth * 0.4))
                  : 40,
            };

      map.flyTo({
        center: foodFlyToCoordinates,
        zoom: Math.max(map.getZoom(), 14.5),
        duration: 900,
        essential: true,
        padding,
      });
    }
  }, [map, containerRef, selectedFoodIdRef, selectedFoodPinId, foodFlyToCoordinates]);

  // Fetch Food POIs whenever overlay / filters / sort / district / viewport change
  const isFoodOverlayActive = activeLayers.has('food');

  useEffect(() => {
    if (!isFoodOverlayActive) {
      setFoodPinsStatus({ loading: false });
      return;
    }

    if (!map) return;

    let cancelled = false;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const foodService = getFoodService();

    const activeDistrictPcode =
      uiVersion === 'v2' ? foodDistrictPcode : selectedDistrictPcode;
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

        foodGeoJsonRef.current = scopedFc;
        setFoodPins(scopedFc.features);
        const src = map.getSource('food-pois') as GeoJSONSource | undefined;
        if (src) {
          src.setData(scopedFc);
          if (selectedFoodIdRef.current) {
            try {
              map.setFeatureState(
                { source: 'food-pois', id: selectedFoodIdRef.current },
                { selected: true }
              );
            } catch {
              // Ignore if outside cluster range
            }
          }
        }

        setFoodPinsStatus({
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
        if (cancelled || seq !== foodFetchSeqRef.current) return;

        const lang = languageRef.current;

        if (isFoodApiError(err)) {
          if (err.code === 'INVALID_BBOX' && !forceNational) {
            void runFetch(true);
            return;
          }
          if (err.code === 'INVALID_DISTRICT') {
            if (uiVersionRef.current === 'v2') {
              setFoodDistrictPcode(null);
            } else {
              selectDistrictByPcode(null);
            }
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
    isFoodOverlayActive,
    foodCategories,
    foodHasVideoOnly,
    foodSort,
    selectedDistrictPcode,
    foodDistrictPcode,
    uiVersion,
    foodReloadNonce,
    setFoodPins,
    setFoodPinsStatus,
    selectDistrictByPcode,
    setFoodDistrictPcode,
    clearFoodCategories,
    setFoodToastMessage,
  ]);
}
