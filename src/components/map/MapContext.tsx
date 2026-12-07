'use client';

import React, { createContext, useContext, useMemo, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';

interface MapContextValue {
  map: MapLibreMap | null;
  setMap: (map: MapLibreMap | null) => void;
}

const MapContext = createContext<MapContextValue | null>(null);

export function MapProvider({ children }: { children: React.ReactNode }) {
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const value = useMemo(() => ({ map, setMap }), [map]);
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
