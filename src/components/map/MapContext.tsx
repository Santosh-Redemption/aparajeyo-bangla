'use client';

import React, { createContext, useContext, useMemo, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { MapUiVersion } from '@/hooks/useMapUiVersion';

interface MapContextValue {
  map: MapLibreMap | null;
  setMap: (map: MapLibreMap | null) => void;
  uiVersion: MapUiVersion;
}

const MapContext = createContext<MapContextValue | null>(null);

export function MapProvider({
  uiVersion = 'v1',
  children,
}: {
  uiVersion?: MapUiVersion;
  children: React.ReactNode;
}) {
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const value = useMemo(() => ({ map, setMap, uiVersion }), [map, uiVersion]);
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

/** Returns the active Map UI version (`'v1' | 'v2'`) from MapProvider. */
export function useMapUiVersionContext(): MapUiVersion {
  const ctx = useContext(MapContext);
  return ctx?.uiVersion ?? 'v1';
}
