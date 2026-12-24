import { DARK_CANVAS } from '@/components/map/layers/darkCanvas';
import { LIGHT_CANVAS } from '@/components/map/layers/lightCanvas';
import type { Theme } from '@/types';

/** Browser chrome takes the colour at the top of the map: the ground outside Bangladesh. */
export const MAP_THEME_COLOR: Record<Theme, string> = {
  light: LIGHT_CANVAS.outside,
  dark: DARK_CANVAS.outside,
};

/** Points every `theme-color` tag at the app's theme, which need not match the OS scheme. */
export function syncThemeColorMeta(theme: Theme, doc: Document): void {
  doc
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((meta) => meta.setAttribute('content', MAP_THEME_COLOR[theme]));
}
