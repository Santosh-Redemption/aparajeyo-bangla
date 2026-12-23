import type { Map as MapLibreMap } from 'maplibre-gl';
import {
  ALERT_SEVERITIES,
  type AlertCategory,
  type AlertLocationPrecision,
  type AlertSeverity,
} from '@/features/news';
import type { Theme } from '@/types';
import {
  drawDirection3ClusterAlertPip,
  drawDirection3CountPill,
  drawDirection3Pin,
  drawDirection3SeverityPip,
  drawDirection3StreetStack,
  type Direction3PinShape,
  type PinSilhouette,
} from './pinCanvasPrimitives';

const ALERT_PIN_RIM: Readonly<Record<Theme, string>> = {
  light: '#ffffff',
  dark: '#f1f5f9',
};

export interface AlertSeverityMetaV3 {
  readonly id: AlertSeverity;
  readonly glyph: '!' | '▲' | 'i';
  readonly halo: boolean;
  readonly rank: number;
}

export const ALERT_SEVERITY_META_V3: Readonly<Record<AlertSeverity, AlertSeverityMetaV3>> = {
  extreme: { id: 'extreme', glyph: '!', halo: true, rank: 4 },
  severe: { id: 'severe', glyph: '!', halo: true, rank: 3 },
  moderate: { id: 'moderate', glyph: '▲', halo: false, rank: 2 },
  minor: { id: 'minor', glyph: 'i', halo: false, rank: 1 },
};

/**
 * Direction 3 CAP Severity print-ink Alert fills (`>= 4.5:1` WCAG AA contrast against `#ffffff`).
 * Dark `severe` (`#d2450e`) and `moderate` (`#bd5909`) are minimally adjusted from
 * `#d9480f` (4.30:1) / `#c25e0a` (4.29:1) to clear 4.57:1 against pure white glyphs.
 */
export const ALERT_SEVERITY_PIN_FILL: Readonly<
  Record<Theme, Readonly<Record<AlertSeverity, string>>>
> = {
  light: {
    extreme: '#b91c1c',
    severe: '#c2410c',
    moderate: '#b45309',
    minor: '#0369a1',
  },
  dark: {
    extreme: '#dc2626',
    severe: '#d2450e',
    moderate: '#bd5909',
    minor: '#0374b5',
  },
};

/**
 * Canonical 24×24 filled silhouettes copied verbatim from `food_travel_alerts_pins_bloom_mock.html`.
 */
export const ALERT_CATEGORY_SILHOUETTES: Readonly<Record<AlertCategory, PinSilhouette>> = {
  // Iconic 2-arm hurricane / cyclone vortex with open eye cutout
  weather_cyclone: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 6.8a5.2 5.2 0 0 0-5.15 4.45c.1-3.3 2.85-6.6 7.35-7.45a.75.75 0 0 1 .48 1.42C12.75 5.85 11.75 6.35 12 6.8ZM12 17.2a5.2 5.2 0 0 0 5.15-4.45c-.1 3.3-2.85 6.6-7.35 7.45a.75.75 0 0 1-.48-1.42c1.93-.63 2.93-1.13 2.68-1.58Z' },
      {
        d: 'M12 6.8a5.2 5.2 0 1 0 0 10.4 5.2 5.2 0 0 0 0-10.4Zm0 2.7a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z',
        fillRule: 'evenodd',
      },
    ],
  },
  // Submerged house + rising waves
  flood: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 3.7 4.1 10h2.1v4.2h3.4V11h4.8v3.2h3.4V10h2.1L12 3.7Z' },
      { d: 'M3 15.6c1.9 0 2.35-1.15 4.25-1.15s2.35 1.15 4.75 1.15 2.85-1.15 4.75-1.15 2.35 1.15 4.25 1.15v1.9c-1.9 0-2.35-1.15-4.25-1.15s-2.35 1.15-4.75 1.15-2.85-1.15-4.75-1.15-2.35 1.15-4.25 1.15v-1.9Z' },
      { d: 'M3 19.3c1.9 0 2.35-1.05 4.25-1.05s2.35 1.05 4.75 1.05 2.85-1.05 4.75-1.05 2.35 1.05 4.25 1.05v1.7c-1.9 0-2.35-1.05-4.25-1.05s-2.35 1.05-4.75 1.05-2.85-1.05-4.75-1.05-2.35 1.05-4.25 1.05v-1.7Z' },
    ],
  },
  // Seismic pulse waveform
  earthquake: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M9.8 4.4a.95.95 0 0 0-.91.68L6.8 12.1H3.6a.95.95 0 1 0 0 1.9h3.9a.95.95 0 0 0 .91-.68l1.2-4.05 2.4 9.5a.95.95 0 0 0 1.84.02l1.85-6.95 1.1 3.1a.95.95 0 0 0 .9.63h2.7a.95.95 0 1 0 0-1.9h-2.02l-1.85-5.2a.95.95 0 0 0-1.82.06l-1.78 6.68-2.35-9.35a.95.95 0 0 0-.88-.72Z' },
      { d: 'M4.2 19.2h15.6v1.5H4.2v-1.5Z' },
    ],
  },
  // Wheat / crop stalk
  agriculture: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 3.2c-1.1 1.2-1.45 2.6-.7 3.7.75-1.1.75-2.5.7-3.7Z' },
      { d: 'M11.2 10.6V20.5a.8.8 0 0 0 1.6 0V10.6h-1.6Z' },
      { d: 'M11.6 9.5c-2.5-.2-4.1-1.95-4.1-4.15 2.25.05 4.1 1.7 4.1 4.15Zm.8 0c0-2.45 1.85-4.1 4.1-4.15 0 2.2-1.6 3.95-4.1 4.15Zm-.8 4.1c-2.6-.2-4.2-1.95-4.2-4.2 2.3.05 4.2 1.75 4.2 4.2Zm.8 0c0-2.45 1.9-4.15 4.2-4.2 0 2.25-1.6 4-4.2 4.2Zm-.8 4c-2.45-.18-3.95-1.8-3.95-3.9 2.15.05 3.95 1.6 3.95 3.9Zm.8 0c0-2.3 1.8-3.85 3.95-3.9 0 2.1-1.5 3.72-3.95 3.9Z' },
    ],
  },
  // Shield + medical cross
  health: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M12 3.1 4.8 6.1v5.55c0 4.65 3.05 8.2 7.2 9.55 4.15-1.35 7.2-4.9 7.2-9.55V6.1L12 3.1Zm-1.35 5.1h2.7v2.45h2.45v2.7h-2.45v2.45h-2.7v-2.45H8.2v-2.7h2.45V8.2Z',
        fillRule: 'evenodd',
      },
    ],
  },
  // Shield + padlock cutout
  cyber: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M12 3.1 4.8 6.1v5.55c0 4.65 3.05 8.2 7.2 9.55 4.15-1.35 7.2-4.9 7.2-9.55V6.1L12 3.1Zm0 4.6a2.3 2.3 0 0 1 2.3 2.3v1h.3a.8.8 0 0 1 .8.8v3.5a.8.8 0 0 1-.8.8H9.4a.8.8 0 0 1-.8-.8v-3.5a.8.8 0 0 1 .8-.8h.3v-1A2.3 2.3 0 0 1 12 7.7Zm0 1.3a1 1 0 0 0-1 1v1h2v-1a1 1 0 0 0-1-1Z',
        fillRule: 'evenodd',
      },
    ],
  },
  // High-voltage bolt
  power: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M13.5 3.2 5.4 13.1h5.3l-1.1 7.7 9-10.3h-5.4l1.3-7.3Z' },
    ],
  },
  // Transit bus front (News match)
  transport: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M6.5 3.5C5.1 3.5 4 4.6 4 6v10.5c0 1.1.7 2 1.7 2.3V21h2.2v-2h8.2v2h2.2v-2.2c1-.3 1.7-1.2 1.7-2.3V6c0-1.4-1.1-2.5-2.5-2.5h-11zm-.3 3h11.6v5H6.2v-5zm1.5 7.3a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm8.6 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z',
        fillRule: 'evenodd',
      },
    ],
  },
  // Verified seal + checkmark
  fact_check: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M12 3.2c1.1 0 2.05.62 2.55 1.52a2.9 2.9 0 0 1 3.12.75 2.9 2.9 0 0 1 .75 3.12c.9.5 1.52 1.45 1.52 2.55v1.72c0 1.1-.62 2.05-1.52 2.55a2.9 2.9 0 0 1-.75 3.12 2.9 2.9 0 0 1-3.12.75c-.5.9-1.45 1.52-2.55 1.52s-2.05-.62-2.55-1.52a2.9 2.9 0 0 1-3.12-.75 2.9 2.9 0 0 1-.75-3.12c-.9-.5-1.52-1.45-1.52-2.55v-1.72c0-1.1.62-2.05 1.52-2.55a2.9 2.9 0 0 1 .75-3.12 2.9 2.9 0 0 1 3.12-.75c.5-.9 1.45-1.52 2.55-1.52Zm3.85 6.55a.95.95 0 0 0-1.35-.05l-3.45 3.35-1.45-1.4a.95.95 0 0 0-1.32 1.37l2.12 2.05a.95.95 0 0 0 1.32 0l4.12-4a.95.95 0 0 0 .01-1.32Z',
        fillRule: 'evenodd',
      },
    ],
  },
  // Megaphone / bullhorn
  unrest: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M18.6 4.1a.9.9 0 0 1 .9.9v11.6a.9.9 0 0 1-1.37.77l-7.23-3.67H6.2a1.9 1.9 0 0 1-1.9-1.9V9.8a1.9 1.9 0 0 1 1.9-1.9h4.7l7.23-3.67a.9.9 0 0 1 .47-.13Z' },
      { d: 'M7.2 14.3h2.3l1.15 4.9a1 1 0 0 1-.97 1.23H8.8a1 1 0 0 1-.98-.8l-.62-5.33Z' },
      { d: 'M20.5 8.8h.8a.75.75 0 0 1 0 1.5h-.8V8.8Zm0 2.7h1.2a.75.75 0 0 1 0 1.5h-1.2v-1.5Z' },
    ],
  },
  // Police badge + star cutout
  law_enforcement: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M12 3.1 4.8 6.1v5.55c0 4.65 3.05 8.2 7.2 9.55 4.15-1.35 7.2-4.9 7.2-9.55V6.1L12 3.1Zm0 4.45 1.15 2.4 2.65.38-1.92 1.85.46 2.62L12 13.55 9.66 14.8l.46-2.62-1.92-1.85 2.65-.38L12 7.55Z',
        fillRule: 'evenodd',
      },
    ],
  },
  // Warning triangle + ! cutout
  multi_hazard: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M10.7 4.45a1.5 1.5 0 0 1 2.6 0l7.45 13.15a1.5 1.5 0 0 1-1.3 2.24H4.55a1.5 1.5 0 0 1-1.3-2.24L10.7 4.45ZM11.05 9.4v4.9a.95.95 0 1 0 1.9 0V9.4a.95.95 0 1 0-1.9 0Zm.95 6.8a1.15 1.15 0 1 0 0 2.3 1.15 1.15 0 0 0 0-2.3Z',
        fillRule: 'evenodd',
      },
    ],
  },
};

export function resolveAlertCategory(category: string | null | undefined): AlertCategory {
  if (category && Object.prototype.hasOwnProperty.call(ALERT_CATEGORY_SILHOUETTES, category)) {
    return category as AlertCategory;
  }
  return 'multi_hazard';
}

export function resolveAlertSeverity(severity: string | null | undefined): AlertSeverity {
  if (severity && Object.prototype.hasOwnProperty.call(ALERT_SEVERITY_META_V3, severity)) {
    return severity as AlertSeverity;
  }
  return 'moderate';
}

export function resolveAlertPrecision(
  precision: string | null | undefined
): AlertLocationPrecision {
  if (precision === 'Exact' || precision === 'District-wide' || precision === 'National') {
    return precision;
  }
  return 'District-wide';
}

function precisionSlug(precision: Direction3PinShape): 'exact' | 'district' | 'national' {
  if (precision === 'Exact') return 'exact';
  if (precision === 'National') return 'national';
  return 'district';
}

export function getAlertPinImageId(
  precision: Direction3PinShape,
  category: AlertCategory,
  severity: AlertSeverity,
  theme: Theme
): string {
  return `alert-pin-${precisionSlug(precision)}-${category}-${severity}-${theme}`;
}

export function getAlertStreetStackImageId(
  category: AlertCategory,
  severity: AlertSeverity,
  theme: Theme
): string {
  return `alert-street-stack-${category}-${severity}-${theme}`;
}

export function getAlertSeverityPipImageId(severity: AlertSeverity, theme: Theme): string {
  return `alert-sev-pip-${severity}-${theme}`;
}

export function getAlertCountPillImageId(theme: Theme): string {
  return `alert-count-pill-${theme}`;
}

export function getAlertClusterPipImageId(theme: Theme): string {
  return `alert-cluster-pip-${theme}`;
}

function addImageSafe(map: MapLibreMap, id: string, data: ImageData | null): void {
  if (!data || map.hasImage(id)) return;
  try {
    map.addImage(id, data, { pixelRatio: 2 });
  } catch {
    // Ignore concurrent registration
  }
}

/**
 * Registers only lightweight shared Alert sprites on startup/theme switch:
 * count pill, cluster alert pip, and 4 severity pips (6 icons total, NOT 144 permutations).
 */
export function registerAlertBaseIcons(map: MapLibreMap, theme: Theme): void {
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') return;

  const rim = ALERT_PIN_RIM[theme];

  const countPillId = getAlertCountPillImageId(theme);
  if (!map.hasImage(countPillId)) {
    addImageSafe(map, countPillId, drawDirection3CountPill(theme));
  }

  const clusterPipId = getAlertClusterPipImageId(theme);
  if (!map.hasImage(clusterPipId)) {
    addImageSafe(map, clusterPipId, drawDirection3ClusterAlertPip(theme));
  }

  for (const severity of ALERT_SEVERITIES) {
    const pipId = getAlertSeverityPipImageId(severity, theme);
    if (map.hasImage(pipId)) continue;
    addImageSafe(
      map,
      pipId,
      drawDirection3SeverityPip(
        ALERT_SEVERITY_META_V3[severity].glyph,
        ALERT_SEVERITY_PIN_FILL[theme][severity],
        rim
      )
    );
  }
}

/**
 * Lazily and idempotently registers exact `(precision, category, severity, theme)` pin
 * and street-stack sprites needed by the given alert features.
 */
export function ensureAlertPinIconsForFeatures(
  map: MapLibreMap,
  features: readonly { properties?: Record<string, unknown> | null }[],
  theme: Theme
): void {
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') return;

  registerAlertBaseIcons(map, theme);
  const rim = ALERT_PIN_RIM[theme];

  for (const feature of features) {
    const props = feature.properties;
    const category = resolveAlertCategory(
      typeof props?.alert_category === 'string' ? props.alert_category : undefined
    );
    const severity = resolveAlertSeverity(
      typeof props?.severity === 'string' ? props.severity : undefined
    );
    const precision = resolveAlertPrecision(
      typeof props?.location_precision === 'string' ? props.location_precision : undefined
    );

    const fill = ALERT_SEVERITY_PIN_FILL[theme][severity];
    const silhouette = ALERT_CATEGORY_SILHOUETTES[category];
    const halo = ALERT_SEVERITY_META_V3[severity].halo;

    const pinId = getAlertPinImageId(precision, category, severity, theme);
    if (!map.hasImage(pinId)) {
      addImageSafe(
        map,
        pinId,
        drawDirection3Pin({ shape: precision, fill, rim, silhouette, theme, halo })
      );
    }

    const stackId = getAlertStreetStackImageId(category, severity, theme);
    if (!map.hasImage(stackId)) {
      addImageSafe(
        map,
        stackId,
        drawDirection3StreetStack({ fill, rim, silhouette, theme })
      );
    }
  }
}
