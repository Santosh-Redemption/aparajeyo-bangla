'use client';

import type { ReactNode } from 'react';
import { ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';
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

  const handleZoomIn = () => {
    map?.zoomIn({ duration: 300 });
  };

  const handleZoomOut = () => {
    map?.zoomOut({ duration: 300 });
  };

  const handleReset = () => {
    map?.flyTo({ center: BANGLADESH_CENTER, zoom: DEFAULT_ZOOM, duration: 1000 });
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
            tooltipSide="left"
          >
            <ZoomIn size={18} />
          </IconButton>

          <IconButton
            onClick={handleZoomOut}
            aria-label={t('controls.zoomOut', language)}
            tooltipSide="left"
          >
            <ZoomOut size={18} />
          </IconButton>
        </>
      )}

      <IconButton
        onClick={handleReset}
        aria-label={t('controls.resetView', language)}
        tooltipSide="left"
      >
        <Maximize2 size={17} />
      </IconButton>
    </HudSurface>
  );
}
