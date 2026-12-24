'use client';

import { useState, type ReactNode } from 'react';
import { ZoomIn, ZoomOut, Maximize2, LocateFixed, Loader2 } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { locateErrorKey, t } from '@/i18n/map';
import { moveCamera } from '@/lib/moveCamera';
import { findContainingFeature } from '@/lib/pointInPolygon';
import { HudSurface, IconButton } from '@/components/hud/primitives';
import { USER_MOVE } from '@/hooks/useMapUrlSync';
import { computeV2MapPadding } from '@/components/map/sheetPadding';
import { resolveV2PanelCamera } from '@/lib/mapPadding';
import { useMapInstance } from './MapContext';
import { BANGLADESH_BOUNDS } from './layers';


export interface MapControlsProps {
  /** Optional slot rendered at the top of the map-controls stack (LayersMenu). */
  layersSlot?: ReactNode;
  /** Hide +/− zoom controls on mobile when the bottom sheet is at half or full detent. */
  hideZoom?: boolean;
}

/** Judged by the district borders: a box around the country would take in Kolkata and Agartala. */
async function isOutsideBangladesh(at: [number, number]): Promise<boolean> {
  try {
    const response = await fetch('/data/bangladesh-districts.geojson');
    const districts = (await response.json()) as GeoJSON.FeatureCollection;
    return findContainingFeature(at, districts) === null;
  } catch {
    // Without the borders, trust the device and move there
    return false;
  }
}

export default function MapControls({
  layersSlot,
  hideZoom = false,
}: MapControlsProps) {
  const map = useMapInstance();
  const language = useMapStore((s) => s.language);
  const [locating, setLocating] = useState(false);
  // The one toast on the map; the name is historical
  const setToast = useMapStore((s) => s.setFoodToastMessage);

  const handleZoomIn = () => {
    map?.zoomIn({ duration: 300 }, USER_MOVE);
  };

  const handleZoomOut = () => {
    map?.zoomOut({ duration: 300 }, USER_MOVE);
  };

  const handleReset = () => {
    if (!map) return;
    const { clientWidth, clientHeight } = map.getContainer();
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // The whole country, inside the canvas that the HUD and any open panel leave free
    map.fitBounds(BANGLADESH_BOUNDS, {
      padding: computeV2MapPadding({
        ...resolveV2PanelCamera(useMapStore.getState()),
        viewportWidth: clientWidth || window.innerWidth,
        viewportHeight: clientHeight || window.innerHeight,
      }),
      absolutePadding: true,
      bearing: 0,
      pitch: 0,
      duration: reducedMotion ? 0 : 1000,
    });
  };

  const handleLocate = () => {
    if (locating || typeof navigator === 'undefined' || !navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const at: [number, number] = [pos.coords.longitude, pos.coords.latitude];
        const outside = await isOutsideBangladesh(at);
        setLocating(false);
        if (outside) {
          setToast(t('locate.outside', language));
          return;
        }
        if (!map) return;
        moveCamera(map, { center: at, zoom: Math.max(map.getZoom(), 14), duration: 1000 }, USER_MOVE);
      },
      (error) => {
        setLocating(false);
        setToast(t(locateErrorKey(error.code), language));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  return (
    <HudSurface
      data-testid="map-controls"
      // Phones: a 36px rail. Each button keeps a 44px wide hit area, and the rows never overlap.
      className="relative flex flex-col gap-0.5 p-1 md:[--radius-hud-control:6px] max-md:gap-0 max-md:p-0 max-md:[&_button]:relative max-md:[&_button]:h-[38px] max-md:[&_button]:min-h-[38px] max-md:[&_button]:w-9 max-md:[&_button]:min-w-9 max-md:[&_button]:before:absolute max-md:[&_button]:before:inset-y-0 max-md:[&_button]:before:-inset-x-1 max-md:[&_button]:before:content-[''] max-md:[&_button>svg]:size-[17px] md:[&_button]:h-9 md:[&_button]:min-h-9 md:[&_button]:w-9 md:[&_button]:min-w-9 md:[&_button>svg]:size-4"
    >
      {layersSlot && (
        <>
          {layersSlot}
          <div
            className="my-0.5 h-px"
            style={{ backgroundColor: 'var(--hud-border)' }}
            aria-hidden="true"
          />
        </>
      )}

      {!hideZoom && (
        <>
          <IconButton
            onClick={handleZoomIn}
            aria-label={t('controls.zoomIn', language)}
            tooltipSide="right"
          >
            <ZoomIn size={18} />
          </IconButton>

          <IconButton
            onClick={handleZoomOut}
            aria-label={t('controls.zoomOut', language)}
            tooltipSide="right"
          >
            <ZoomOut size={18} />
          </IconButton>
        </>
      )}

      <IconButton
        onClick={handleReset}
        aria-label={t('controls.resetView', language)}
        tooltipSide="right"
      >
        <Maximize2 size={17} />
      </IconButton>

      <IconButton
        data-testid="map-locate-btn"
        onClick={handleLocate}
        disabled={locating}
        aria-label={t('controls.currentLocation', language)}
        tooltipSide="right"
      >
        {locating ? <Loader2 size={17} className="animate-spin motion-reduce:animate-none" /> : <LocateFixed size={17} />}
      </IconButton>
    </HudSurface>
  );
}
