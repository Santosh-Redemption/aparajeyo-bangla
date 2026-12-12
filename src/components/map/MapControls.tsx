'use client';

import { useState, type ReactNode } from 'react';
import { ZoomIn, ZoomOut, Maximize2, LocateFixed, Loader2 } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { t } from '@/i18n/map';
import { HudSurface, IconButton } from '@/components/hud/primitives';
import { useMapInstance } from './MapContext';

const BANGLADESH_CENTER: [number, number] = [90.356, 23.685];
const DEFAULT_ZOOM = 6.8;

export interface MapControlsProps {
  /** Optional slot rendered at the top of the map-controls stack (LayersMenu). */
  layersSlot?: ReactNode;
  /** Hide +/− zoom controls on mobile when the bottom sheet is at half or full detent. */
  hideZoom?: boolean;
}

export default function MapControls({
  layersSlot,
  hideZoom = false,
}: MapControlsProps) {
  const map = useMapInstance();
  const language = useMapStore((s) => s.language);
  const [locating, setLocating] = useState(false);

  const handleZoomIn = () => {
    map?.zoomIn({ duration: 300 });
  };

  const handleZoomOut = () => {
    map?.zoomOut({ duration: 300 });
  };

  const handleReset = () => {
    map?.flyTo({ center: BANGLADESH_CENTER, zoom: DEFAULT_ZOOM, duration: 1000 });
  };

  const handleLocate = () => {
    if (locating || typeof navigator === 'undefined' || !navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const targetZoom = map ? Math.max(map.getZoom(), 14) : 14;
        map?.flyTo({
          center: [pos.coords.longitude, pos.coords.latitude],
          zoom: targetZoom,
          duration: 1000,
        });
      },
      () => {
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  return (
    <HudSurface
      data-testid="map-controls"
      className="relative flex flex-col gap-0.5 p-1"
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
        {locating ? <Loader2 size={17} className="animate-spin" /> : <LocateFixed size={17} />}
      </IconButton>
    </HudSurface>
  );
}
