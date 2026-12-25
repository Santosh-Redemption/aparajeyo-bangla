'use client';

import { useEffect, useRef } from 'react';
import { LngLatBounds, type GeoJSONSource, type Map as MapLibreMap } from 'maplibre-gl';
import { computeV2MapPadding } from '@/components/map/sheetPadding';
import { resolveV2PanelCamera } from '@/lib/mapPadding';
import { parseV2UrlState } from '@/lib/mapUrlState';
import { moveCamera } from '@/lib/moveCamera';
import { useMapStore } from '@/store/useMapStore';
import {
  DEVELOPING_EVENT_PINS_SOURCE_ID,
  DEVELOPING_EVENT_TRAJECTORY_SOURCE_ID,
  EMPTY_GEOJSON,
  buildDevelopingEventGeoJson,
  computeFeatureBounds,
  getAffectedDistrictSlugs,
} from '../layers';

export interface UseDevelopingEventLayerParams {
  map: MapLibreMap | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  enrichedGeoJsonRef: React.MutableRefObject<GeoJSON.FeatureCollection | null>;
  developingEventPinsRef: React.MutableRefObject<GeoJSON.FeatureCollection | null>;
  developingEventTrajectoryRef: React.MutableRefObject<GeoJSON.FeatureCollection | null>;
  selectedEventStepIdRef: React.MutableRefObject<string | null>;
  districtsReady?: boolean;
}

/**
 * Synchronizes active Event Story Mode (`developing-event-pins`, `developing-event-trajectory`,
 * affected district highlights, auto-fitBounds, and step selection flyTo) with MapLibre.
 */
export function useDevelopingEventLayer({
  map,
  containerRef,
  enrichedGeoJsonRef,
  developingEventPinsRef,
  developingEventTrajectoryRef,
  selectedEventStepIdRef,
  districtsReady = false,
}: UseDevelopingEventLayerParams) {
  const activeDevelopingEventId = useMapStore((s) => s.activeDevelopingEventId);
  const activeDevelopingEventDetail = useMapStore((s) => s.activeDevelopingEventDetail);
  const selectedEventBstDate = useMapStore((s) => s.selectedEventBstDate);
  const selectedEventStepId = useMapStore((s) => s.selectedEventStepId);
  const selectedEventStepFocusNonce = useMapStore((s) => s.selectedEventStepFocusNonce);

  const lastFittedKeyRef = useRef<string | null>(null);
  const lastFlownStepKeyRef = useRef<string | null>(null);
  const skipFitKeyRef = useRef<string | null>(null);
  const initializedRef = useRef(false);

  // Respect explicit URL cameras on cold load and Back/Forward `popstate`
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!initializedRef.current) {
      initializedRef.current = true;
      const initial = parseV2UrlState(window.location.search);
      skipFitKeyRef.current =
        initial.developingEventId && initial.camera
          ? `${initial.developingEventId}:${initial.developingEventDate ?? 'all'}`
          : null;
    }
    const handlePopstate = () => {
      const p = parseV2UrlState(window.location.search);
      skipFitKeyRef.current =
        p.developingEventId && p.camera
          ? `${p.developingEventId}:${p.developingEventDate ?? 'all'}`
          : null;
    };
    window.addEventListener('popstate', handlePopstate, { capture: true });
    return () => {
      window.removeEventListener('popstate', handlePopstate, { capture: true });
    };
  }, []);

  // Push GeoJSON data & auto-fitBounds on event entry or day filter change
  useEffect(() => {
    if (!activeDevelopingEventId || !activeDevelopingEventDetail) {
      developingEventPinsRef.current = EMPTY_GEOJSON;
      developingEventTrajectoryRef.current = EMPTY_GEOJSON;
      if (!activeDevelopingEventId) {
        lastFittedKeyRef.current = null;
        lastFlownStepKeyRef.current = null;
        skipFitKeyRef.current = null;
      }
      if (map) {
        (map.getSource(DEVELOPING_EVENT_PINS_SOURCE_ID) as GeoJSONSource | undefined)?.setData(
          EMPTY_GEOJSON
        );
        (
          map.getSource(DEVELOPING_EVENT_TRAJECTORY_SOURCE_ID) as GeoJSONSource | undefined
        )?.setData(EMPTY_GEOJSON);
      }
      return;
    }

    const bundle = buildDevelopingEventGeoJson(
      activeDevelopingEventDetail,
      selectedEventBstDate
    );
    developingEventPinsRef.current = bundle.pins;
    developingEventTrajectoryRef.current = bundle.trajectory;

    if (!map) return;

    (map.getSource(DEVELOPING_EVENT_PINS_SOURCE_ID) as GeoJSONSource | undefined)?.setData(
      bundle.pins
    );
    (
      map.getSource(DEVELOPING_EVENT_TRAJECTORY_SOURCE_ID) as GeoJSONSource | undefined
    )?.setData(bundle.trajectory);

    if (selectedEventStepIdRef.current) {
      try {
        map.setFeatureState(
          { source: DEVELOPING_EVENT_PINS_SOURCE_ID, id: selectedEventStepIdRef.current },
          { selected: true }
        );
      } catch {
        // Ignore if step is National or filtered out
      }
    }

    const fitKey = `${activeDevelopingEventDetail.id}:${selectedEventBstDate ?? 'all'}`;
    if (lastFittedKeyRef.current === fitKey) return;

    if (skipFitKeyRef.current === fitKey) {
      skipFitKeyRef.current = null;
      lastFittedKeyRef.current = fitKey;
      return;
    }

    const bounds = new LngLatBounds();
    const uniqueCoords = new Set<string>();
    for (const f of bundle.pins.features) {
      if (f.geometry.type === 'Point') {
        const coords = f.geometry.coordinates as [number, number];
        bounds.extend(coords);
        uniqueCoords.add(`${coords[0].toFixed(4)},${coords[1].toFixed(4)}`);
      }
    }

    // Fall back / expand to affected district polygons when <= 1 unique coordinate exists
    if (uniqueCoords.size <= 1) {
      if (!enrichedGeoJsonRef.current) {
        // Wait for district polygons to load before stamping lastFittedKeyRef
        return;
      }
      const slugs = new Set(getAffectedDistrictSlugs(activeDevelopingEventDetail));
      for (const feat of enrichedGeoJsonRef.current.features) {
        const code = String(feat.properties?.district_code ?? '');
        if (!slugs.has(code)) continue;
        const featBounds = computeFeatureBounds(feat);
        if (!featBounds.isEmpty()) {
          bounds.extend(featBounds);
        }
      }
    }

    if (!bounds.isEmpty()) {
      lastFittedKeyRef.current = fitKey;
      const viewportWidth =
        containerRef.current?.clientWidth ||
        (typeof window !== 'undefined' ? window.innerWidth : 1280);
      const viewportHeight =
        containerRef.current?.clientHeight ||
        (typeof window !== 'undefined' ? window.innerHeight : 800);
      const padding = computeV2MapPadding({
        ...resolveV2PanelCamera(useMapStore.getState()),
        viewportWidth,
        viewportHeight,
      });

      const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      try {
        // Without `absolutePadding` the fit adds `padding` to what the open drawer already set
        map.fitBounds(bounds, {
          padding,
          absolutePadding: true,
          maxZoom: 11.5,
          duration: reducedMotion ? 0 : 700,
        });
      } catch {
        // Ignore if map is tearing down
      }
    }
  }, [
    map,
    containerRef,
    enrichedGeoJsonRef,
    developingEventPinsRef,
    developingEventTrajectoryRef,
    selectedEventStepIdRef,
    activeDevelopingEventId,
    activeDevelopingEventDetail,
    selectedEventBstDate,
    districtsReady,
  ]);

  // Sync selected step feature-state and flyTo localized step coordinates
  useEffect(() => {
    const prevId = selectedEventStepIdRef.current;
    selectedEventStepIdRef.current = selectedEventStepId;

    if (!map) return;

    if (prevId && prevId !== selectedEventStepId && map.getSource(DEVELOPING_EVENT_PINS_SOURCE_ID)) {
      try {
        map.setFeatureState(
          { source: DEVELOPING_EVENT_PINS_SOURCE_ID, id: prevId },
          { selected: false }
        );
      } catch {
        // Ignore transient source updates
      }
    }

    if (selectedEventStepId && map.getSource(DEVELOPING_EVENT_PINS_SOURCE_ID)) {
      try {
        map.setFeatureState(
          { source: DEVELOPING_EVENT_PINS_SOURCE_ID, id: selectedEventStepId },
          { selected: true }
        );
      } catch {
        // Ignore if step is National (not plotted on map)
      }
    }

    if (!selectedEventStepId || !activeDevelopingEventDetail) return;
    const step = activeDevelopingEventDetail.developments.find(
      (d) => d.cluster.id === selectedEventStepId
    );
    if (!step || step.cluster.location_precision === 'National' || !step.cluster.coordinates) {
      return;
    }

    const flyKey = `${activeDevelopingEventDetail.id}:${selectedEventStepId}:${selectedEventStepFocusNonce}`;
    if (lastFlownStepKeyRef.current === flyKey) return;
    lastFlownStepKeyRef.current = flyKey;

    const viewportWidth =
      containerRef.current?.clientWidth ||
      (typeof window !== 'undefined' ? window.innerWidth : 1280);
    const viewportHeight =
      containerRef.current?.clientHeight ||
      (typeof window !== 'undefined' ? window.innerHeight : 800);
    const padding = computeV2MapPadding({
      ...resolveV2PanelCamera(useMapStore.getState()),
      viewportWidth,
      viewportHeight,
    });

    try {
      moveCamera(map, {
        center: step.cluster.coordinates,
        zoom: Math.max(map.getZoom(), 10.5),
        duration: 750,
        padding,
      });
    } catch {
      // Ignore if map is tearing down
    }
  }, [
    map,
    containerRef,
    selectedEventStepIdRef,
    selectedEventStepId,
    selectedEventStepFocusNonce,
    activeDevelopingEventDetail,
  ]);
}
