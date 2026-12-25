import type { FlyToOptions } from 'maplibre-gl';
import {
  computeV2MapPadding,
  resolveV2PanelCamera,
  type V2PanelCameraState,
} from '@/lib/mapPadding';
import type { UrlCameraState } from '@/lib/mapUrlState';

export type CameraTarget = Pick<FlyToOptions, 'center' | 'zoom' | 'padding' | 'duration'>;

export const POPSTATE_CAMERA_MOVE = { popstateRestore: true } as const;
export const POPSTATE_CAMERA_DURATION_MS = 750;

interface CameraMap {
  jumpTo(options: Omit<CameraTarget, 'duration'>, eventData?: object): unknown;
  flyTo(options: CameraTarget, eventData?: object): unknown;
}

export interface PopstateCameraMap extends CameraMap {
  getZoom(): number;
  getContainer?: () => { clientWidth: number; clientHeight: number } | null;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Flies to `target`, or jumps there when the visitor asked for reduced motion. */
export function moveCamera(map: CameraMap, target: CameraTarget, eventData?: object): void {
  if (prefersReducedMotion()) {
    const { duration: _duration, ...camera } = target;
    void _duration;
    map.jumpTo(camera, eventData);
    return;
  }
  // No `essential: true`: that would make MapLibre animate even with reduced motion on
  map.flyTo(target, eventData);
}

/** Picks the camera to restore on `popstate`: URL camera first, else pre-selection camera when closing. */
export function resolvePopstateRestoreCamera(
  parsedCamera: UrlCameraState | null,
  preSelectionCamera: UrlCameraState | null,
  hasSelection: boolean
): UrlCameraState | null {
  if (parsedCamera !== null) return parsedCamera;
  if (!hasSelection && preSelectionCamera !== null) return preSelectionCamera;
  return null;
}

/** Smoothly restores the map camera on `popstate` with padding matching the destination panel state. */
export function restoreCameraOnPopstate(
  map: PopstateCameraMap,
  target: UrlCameraState,
  state: V2PanelCameraState,
  viewport?: { width: number; height: number }
): void {
  const container = map.getContainer?.();
  const viewportWidth =
    viewport?.width ??
    (container?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280));
  const viewportHeight =
    viewport?.height ??
    (container?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 800));
  const padding = computeV2MapPadding({
    ...resolveV2PanelCamera(state),
    viewportWidth,
    viewportHeight,
  });

  moveCamera(
    map,
    {
      center: target.center,
      zoom: target.zoom ?? map.getZoom(),
      padding,
      duration: POPSTATE_CAMERA_DURATION_MS,
    },
    POPSTATE_CAMERA_MOVE
  );
}
