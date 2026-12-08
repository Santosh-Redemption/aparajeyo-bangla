import type { LayerSpecification } from 'maplibre-gl';
import {
  ALERT_CATEGORIES,
  ALERT_CATEGORY_STYLE,
  ALERT_OVERLAY_SPEC,
  ALERT_SEVERITIES,
  ALERT_SEVERITY_STYLE,
} from '@/features/news';
import type { MapLayerContext } from './types';

export const ALERT_PIN_LAYER_IDS = [
  'alert-pins-ring',
  'alert-pins-circle',
  'alert-pins-glyph',
  'alert-pins-label',
] as const;

export const ALERT_PIN_FILTER: unknown[] = [
  '==',
  ['get', 'pin_type'],
  ALERT_OVERLAY_SPEC.pin_type,
];

/**
 * Pure MapLibre layer specs for Contract v2.2 Official Public-Safety Alerts (`alert-pins`).
 * Supports localized pins (`Exact`, `District-wide`) and anchored `National` pins.
 */
export function buildAlertPinLayers(ctx: MapLayerContext): LayerSpecification[] {
  const isDark = ctx.theme === 'dark';
  const alertsHidden = ctx.alertsStatus === 'hidden';
  const visibility = !alertsHidden && ctx.overlays.alerts ? 'visible' : 'none';

  const severityColorMatch: unknown[] = ['match', ['get', 'severity']];
  for (const sev of ALERT_SEVERITIES) {
    severityColorMatch.push(sev, ALERT_SEVERITY_STYLE[sev].color);
  }
  severityColorMatch.push('#d97706');

  const categoryColorMatch: unknown[] = ['match', ['get', 'alert_category']];
  for (const cat of ALERT_CATEGORIES) {
    categoryColorMatch.push(cat, ALERT_CATEGORY_STYLE[cat].color);
  }
  categoryColorMatch.push('#ea580c');

  const glyphMatch: unknown[] = ['match', ['get', 'severity']];
  for (const sev of ALERT_SEVERITIES) {
    glyphMatch.push(sev, ALERT_SEVERITY_STYLE[sev].glyph);
  }
  glyphMatch.push('!');

  const labelField =
    ctx.language === 'bn'
      ? ['coalesce', ['get', 'headline_bn'], ['get', 'headline_en'], '']
      : ['coalesce', ['get', 'headline_en'], ['get', 'headline_bn'], ''];

  const severityBaseRadius: unknown[] = [
    'match',
    ['get', 'severity'],
    'extreme',
    11,
    'severe',
    9.5,
    'moderate',
    8.5,
    'minor',
    7.5,
    8.5,
  ];

  const circleRadius: unknown[] = [
    'case',
    ['boolean', ['feature-state', 'selected'], false],
    ['+', severityBaseRadius, 3],
    ['boolean', ['feature-state', 'hover'], false],
    ['+', severityBaseRadius, 2],
    severityBaseRadius,
  ];

  const ringBaseRadius: unknown[] = [
    'case',
    ['==', ['get', 'location_precision'], 'National'],
    ['+', severityBaseRadius, 10],
    ['==', ['get', 'location_precision'], 'District-wide'],
    ['+', severityBaseRadius, 8],
    ['+', severityBaseRadius, 5.5],
  ];

  const ringRadius: unknown[] = [
    'case',
    ['boolean', ['feature-state', 'selected'], false],
    ['+', ringBaseRadius, 3],
    ['boolean', ['feature-state', 'hover'], false],
    ['+', ringBaseRadius, 2],
    ringBaseRadius,
  ];

  return [
    {
      id: 'alert-pins-ring',
      type: 'circle',
      source: 'alert-pins',
      filter: ALERT_PIN_FILTER as never,
      layout: { visibility },
      paint: {
        'circle-radius': ringRadius as never,
        'circle-color': severityColorMatch as never,
        'circle-opacity': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          0.32,
          ['==', ['get', 'location_precision'], 'National'],
          0.24,
          ['==', ['get', 'location_precision'], 'District-wide'],
          0.16,
          0.22,
        ],
        'circle-stroke-color': categoryColorMatch as never,
        'circle-stroke-width': [
          'case',
          ['==', ['get', 'location_precision'], 'National'],
          2.6,
          ['==', ['get', 'location_precision'], 'District-wide'],
          2.2,
          1.6,
        ],
        'circle-stroke-opacity': 0.88,
      },
    } as LayerSpecification,
    {
      id: 'alert-pins-circle',
      type: 'circle',
      source: 'alert-pins',
      filter: ALERT_PIN_FILTER as never,
      layout: { visibility },
      paint: {
        'circle-radius': circleRadius as never,
        'circle-color': severityColorMatch as never,
        'circle-opacity': 0.96,
        'circle-stroke-color': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          '#fbbf24',
          isDark ? '#020617' : '#ffffff',
        ],
        'circle-stroke-width': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          3,
          ['boolean', ['feature-state', 'hover'], false],
          2.5,
          2,
        ],
      },
    } as LayerSpecification,
    {
      id: 'alert-pins-glyph',
      type: 'symbol',
      source: 'alert-pins',
      filter: ALERT_PIN_FILTER as never,
      layout: {
        visibility,
        'text-field': glyphMatch as never,
        'text-font': ['Open Sans Bold'],
        'text-size': 11,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': '#ffffff',
      },
    } as LayerSpecification,
    {
      id: 'alert-pins-label',
      type: 'symbol',
      source: 'alert-pins',
      minzoom: 9.5,
      filter: ALERT_PIN_FILTER as never,
      layout: {
        visibility,
        'text-field': labelField as never,
        'text-font': ['Open Sans Regular'],
        'text-size': 11,
        'text-offset': [0, 1.5],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': isDark ? '#f8fafc' : '#0f172a',
        'text-halo-color': isDark ? '#020617' : '#ffffff',
        'text-halo-width': 1.6,
      },
    } as LayerSpecification,
  ];
}
