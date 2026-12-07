'use client';

import type { ReactNode } from 'react';
import { ZoomIn, ZoomOut, Maximize2, Sun, Moon } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { t } from '@/i18n/map';
import { HudSurface, IconButton } from '@/components/hud/primitives';
import { useMapInstance } from './MapContext';
import { cn } from '@/lib/utils';

const BANGLADESH_CENTER: [number, number] = [90.356, 23.685];
const DEFAULT_ZOOM = 6.8;

export interface MapControlsProps {
  layout?: 'v1' | 'v2';
  /** Optional slot rendered at the top of the v2 map-controls stack (LayersMenu in Chunk 8). */
  layersSlot?: ReactNode;
  /** Hide +/− zoom controls on mobile when the bottom sheet is at half or full detent. */
  hideZoom?: boolean;
}

export default function MapControls({
  layout = 'v1',
  layersSlot,
  hideZoom = false,
}: MapControlsProps) {
  const isV2 = layout === 'v2';
  const map = useMapInstance();
  const theme = useMapStore((s) => s.theme);
  const language = useMapStore((s) => s.language);
  const toggleTheme = useMapStore((s) => s.toggleTheme);
  const isDrawerOpen = useMapStore((s) => s.isDrawerOpen);
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const selectedNewsPinId = useMapStore((s) => s.selectedNewsPinId);
  const anyRightDrawerOpen =
    isDrawerOpen || selectedFoodPinId !== null || selectedNewsPinId !== null;
  const isDark = theme === 'dark';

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
      className={cn(
        'flex flex-col gap-0.5 p-1',
        isV2
          ? 'relative'
          : cn(
              'fixed bottom-5 z-40 transition-all duration-300',
              anyRightDrawerOpen ? 'right-4 md:right-[436px]' : 'right-4'
            )
      )}
    >
      {isV2 && layersSlot && (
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

      {!isV2 && (
        <>
          <div
            className="my-0.5 h-px"
            style={{ backgroundColor: 'var(--hud-border)' }}
            aria-hidden="true"
          />

          <IconButton
            data-testid="theme-toggle"
            onClick={toggleTheme}
            aria-label={
              isDark
                ? t('controls.switchToLight', language)
                : t('controls.switchToDark', language)
            }
            tooltipSide="left"
            className={isDark ? 'text-amber-400' : undefined}
          >
            {isDark ? <Sun size={18} /> : <Moon size={18} />}
          </IconButton>
        </>
      )}
    </HudSurface>
  );
}
