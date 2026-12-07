/**
 * Canonical Map UI v2 design tokens (SPEC.md §2.5), mirrored in `src/app/globals.css`.
 * Exported as TypeScript constants so MapLibre paint expressions and WCAG contrast
 * unit tests share a single source of truth.
 */

export interface MapThemeTokens {
  readonly basemapLand: string;
  readonly hudBgHex: string;
  readonly hudBgAlpha: number;
  readonly hudText: string;
  readonly hudTextMuted: string;
  readonly brand: string;
  readonly lensFood: string;
  readonly lensNews: string;
  readonly lensTravel: string;
  readonly alertCritical: string;
  readonly alertHigh: string;
  readonly alertAdvisory: string;
  readonly selectionRing: string;
  readonly selectionHalo: string;
  readonly districtBorderHex: string;
  readonly districtBorderAlpha: number;
}

export const MAP_TOKENS: Record<'light' | 'dark', MapThemeTokens> = {
  light: {
    basemapLand: '#f2f2f2',
    hudBgHex: '#ffffff',
    hudBgAlpha: 0.92,
    hudText: '#0f172a',
    hudTextMuted: '#475569',
    brand: '#005a43',
    lensFood: '#047857',
    lensNews: '#4338ca',
    lensTravel: '#7c3aed',
    alertCritical: '#d93829',
    // Darkened from #d97706 (2.85:1 on Positron #f2f2f2) to #b45309 (4.45:1) to pass WCAG 2.2 AA
    alertHigh: '#b45309',
    alertAdvisory: '#475569',
    selectionRing: '#0f172a',
    selectionHalo: '#ffffff',
    // Adjusted from slate-400@70% (1.71:1) to slate-600@80% so borders clear 3:1 on Positron
    districtBorderHex: '#475569',
    districtBorderAlpha: 0.8,
  },
  dark: {
    basemapLand: '#262626',
    hudBgHex: '#0f172a',
    hudBgAlpha: 0.88,
    hudText: '#f8fafc',
    hudTextMuted: '#94a3b8',
    brand: '#10b981',
    lensFood: '#34d399',
    lensNews: '#818cf8',
    lensTravel: '#a78bfa',
    alertCritical: '#f87171',
    alertHigh: '#fbbf24',
    alertAdvisory: '#94a3b8',
    selectionRing: '#ffffff',
    selectionHalo: '#0f172a',
    // Adjusted from slate-500@70% (2.6:1) to slate-400@75% so borders clear 3:1 on Dark Matter
    districtBorderHex: '#94a3b8',
    districtBorderAlpha: 0.75,
  },
};

export const MAP_Z_INDEX = {
  map: 0,
  hud: 20,
  popover: 30,
  panel: 40,
  toast: 50,
} as const;

export const MAP_RADII = {
  container: 16,
  control: 12,
  chip: 9999,
} as const;
