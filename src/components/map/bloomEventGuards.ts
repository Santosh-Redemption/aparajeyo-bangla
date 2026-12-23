export const NATIVE_BLOOM_GUARD_EVENTS = [
  'click',
  'mousedown',
  'dblclick',
  'pointerdown',
  'touchstart',
] as const;

/**
 * Stops native DOM events inside a bloom Marker container from bubbling to
 * MapLibre's canvas container (preventing accidental map click/dblclick zoom).
 */
export function attachNativeBloomEventGuards(el: HTMLElement): () => void {
  const stop = (e: Event) => {
    e.stopPropagation();
  };
  for (const eventName of NATIVE_BLOOM_GUARD_EVENTS) {
    el.addEventListener(eventName, stop);
  }
  return () => {
    for (const eventName of NATIVE_BLOOM_GUARD_EVENTS) {
      el.removeEventListener(eventName, stop);
    }
  };
}

/**
 * Dismisses an active bloom only when zooming OUT across/below the threshold.
 * Prevents zoom-in animations (e.g. flyTo) from immediately collapsing a bloom.
 */
export function shouldDismissBloomOnZoom(
  prevZoom: number,
  nextZoom: number,
  threshold: number
): boolean {
  return nextZoom < prevZoom - 0.01 && nextZoom <= threshold;
}
