/**
 * Instant feedback for a press: phones have no hover, so without it a tap feels ignored.
 * Tailwind 4 writes `scale-*` to the `scale` property, so that is what transitions.
 * With reduced motion only the colour changes.
 */
export const PRESS_CLASS =
  'transition-[scale,background-color,color,border-color] duration-[140ms] ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] disabled:active:scale-100 motion-reduce:transition-colors motion-reduce:active:scale-100';
