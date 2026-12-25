'use client';

import { useEffect, useRef } from 'react';
import { overlayHistory, type MobileOverlay } from '@/lib/overlayHistory';

export type MobileOverlayControls = Record<
  MobileOverlay,
  { open: boolean; close: () => void }
>;

/**
 * Lets phone Back close Ora, the Passport, Layers, and Developing. `useMapUrlSync` must be mounted
 * alongside: it receives the `popstate` and hands it to `overlayHistory` first.
 */
export function useOverlayHistory(enabled: boolean, overlays: MobileOverlayControls): void {
  const controlsRef = useRef(overlays);
  useEffect(() => {
    controlsRef.current = overlays;
  });

  const ora = enabled && overlays.ora.open;
  const passport = enabled && overlays.passport.open;
  const layers = enabled && overlays.layers.open;
  const developing = enabled && overlays.developing.open;

  useEffect(() => {
    const open: MobileOverlay[] = [];
    if (ora) open.push('ora');
    if (passport) open.push('passport');
    if (layers) open.push('layers');
    if (developing) open.push('developing');
    overlayHistory.sync(open, (name) => controlsRef.current[name].close());
  }, [ora, passport, layers, developing]);

  useEffect(() => () => overlayHistory.reset(), []);
}
