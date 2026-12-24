'use client';

import { useState } from 'react';
import { USER_MOVE } from '@/hooks/useMapUrlSync';
import { locateErrorKey, t } from '@/i18n/map';
import { loadDistrictGeo } from '@/lib/loadDistrictGeo';
import { moveCamera } from '@/lib/moveCamera';
import { findContainingFeature } from '@/lib/pointInPolygon';
import { useMapStore } from '@/store/useMapStore';
import { useMapInstance } from './MapContext';

/** Judged by the district borders: a box around the country would take in Kolkata and Agartala. */
async function isOutsideBangladesh(at: [number, number]): Promise<boolean> {
  try {
    return findContainingFeature(at, await loadDistrictGeo()) === null;
  } catch {
    // Without the borders, trust the device and move there
    return false;
  }
}

/** Moves the map to the reader: the location button and the search suggestion "Near you". */
export function useLocateUser() {
  const map = useMapInstance();
  const language = useMapStore((s) => s.language);
  // The one toast on the map; the name is historical
  const setToast = useMapStore((s) => s.setFoodToastMessage);
  const [locating, setLocating] = useState(false);

  const locate = () => {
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

  return { locate, locating };
}
