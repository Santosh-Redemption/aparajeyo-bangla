'use client';

import { useEffect, useRef } from 'react';
import { overlayHistory, type MobileOverlay } from '@/lib/overlayHistory';

export type MobileOverlayControls = Record<
  MobileOverlay,
  { open: boolean; close: () => void }
>;

/**
 * Lets phone Back close Ora, the Passport and Layers. `useMapUrlSync` must be mounted alongside:
 * it receives the `popstate` and hands it to `overlayHistory` first.
 */
export function useOverlayHistory(enabled: boolean, overlays: MobileOverlayControls): void {
  const controlsRef = useRef(overlays);
  useEffect(() => {
    controlsRef.current = overlays;
  });

  const ora = enabled && overlays.ora.open;
  const passport = enabled && overlays.passport.open;
  const layers = enabled && overlays.layers.open;

  useEffect(() => {
    const open: MobileOverlay[] = [];
    if (ora) open.push('ora');
    if (passport) open.push('passport');
    if (layers) open.push('layers');
    overlayHistory.sync(open, (name) => controlsRef.current[name].close());
  }, [ora, passport, layers]);

  useEffect(() => () => overlayHistory.reset(), []);
}
