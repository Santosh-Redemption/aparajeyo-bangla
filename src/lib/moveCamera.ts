import type { FlyToOptions } from 'maplibre-gl';

export type CameraTarget = Pick<FlyToOptions, 'center' | 'zoom' | 'padding' | 'duration'>;

interface CameraMap {
  jumpTo(options: Omit<CameraTarget, 'duration'>, eventData?: object): unknown;
  flyTo(options: CameraTarget, eventData?: object): unknown;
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
