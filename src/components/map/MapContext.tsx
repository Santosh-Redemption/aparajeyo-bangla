'use client';

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';

type FitDistrictFn = (slug: string) => void;

interface MapContextValue {
  map: MapLibreMap | null;
  setMap: (map: MapLibreMap | null) => void;
  fitDistrictBounds: FitDistrictFn;
  registerFitDistrictBounds: (fn: FitDistrictFn | null) => void;
}

const MapContext = createContext<MapContextValue | null>(null);

export function MapProvider({ children }: { children: React.ReactNode }) {
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const fitDistrictRef = useRef<FitDistrictFn | null>(null);

  const registerFitDistrictBounds = useCallback((fn: FitDistrictFn | null) => {
    fitDistrictRef.current = fn;
  }, []);

  const fitDistrictBounds = useCallback((slug: string) => {
    fitDistrictRef.current?.(slug);
  }, []);

  const value = useMemo(
    () => ({
      map,
      setMap,
      fitDistrictBounds,
      registerFitDistrictBounds,
    }),
    [map, fitDistrictBounds, registerFitDistrictBounds]
  );
  return <MapContext.Provider value={value}>{children}</MapContext.Provider>;
}

/** Returns the active MapLibre instance (or null before mount). */
export function useMapInstance(): MapLibreMap | null {
  const ctx = useContext(MapContext);
  return ctx?.map ?? null;
}

/** Internal setter used by BangladeshMap on mount/unmount. */
export function useSetMapInstance(): (map: MapLibreMap | null) => void {
  const ctx = useContext(MapContext);
  return ctx?.setMap ?? (() => {});
}

/** Fits the map camera bounds to a district polygon by slug. */
export function useFitDistrictBounds(): FitDistrictFn {
  const ctx = useContext(MapContext);
  return ctx?.fitDistrictBounds ?? (() => {});
}

/** Internal registration hook used by useDistrictInteractions. */
export function useRegisterFitDistrictBounds(): (fn: FitDistrictFn | null) => void {
  const ctx = useContext(MapContext);
  return ctx?.registerFitDistrictBounds ?? (() => {});
}
