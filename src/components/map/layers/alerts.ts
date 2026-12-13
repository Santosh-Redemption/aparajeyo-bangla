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

  const circleRadius: unknown[] = [
    'interpolate',
    ['linear'],
    ['zoom'],
    6,
    [
      'case',
      ['boolean', ['feature-state', 'selected'], false],
      9.5,
      ['boolean', ['feature-state', 'hover'], false],
      8,
      [
        'match',
        ['get', 'severity'],
        'extreme',
        6.5,
        'severe',
        5.5,
        'moderate',
        4.5,
        'minor',
        4,
        5,
      ],
    ],
    10,
    [
      'case',
      ['boolean', ['feature-state', 'selected'], false],
      11.5,
      ['boolean', ['feature-state', 'hover'], false],
      10,
      [
        'match',
        ['get', 'severity'],
        'extreme',
        9.5,
        'severe',
        8.5,
        'moderate',
        7.5,
        'minor',
        6.5,
        7.5,
      ],
    ],
  ];

  const ringRadius: unknown[] = [
    'case',
    ['boolean', ['feature-state', 'selected'], false],
    15,
    ['boolean', ['feature-state', 'hover'], false],
    13,
    10,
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
          0.26,
          ['boolean', ['feature-state', 'hover'], false],
          0.18,
          0,
        ],
        'circle-stroke-color': categoryColorMatch as never,
        'circle-stroke-width': 1.5,
        'circle-stroke-opacity': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          0.85,
          ['boolean', ['feature-state', 'hover'], false],
          0.6,
          0,
        ],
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
        'circle-opacity': 0.92,
        'circle-stroke-color': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          '#fbbf24',
          isDark ? '#020617' : '#ffffff',
        ],
        'circle-stroke-width': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          2.5,
          ['boolean', ['feature-state', 'hover'], false],
          2,
          1.5,
        ],
      },
    } as LayerSpecification,
    {
      id: 'alert-pins-glyph',
      type: 'symbol',
      source: 'alert-pins',
      minzoom: 8,
      filter: ALERT_PIN_FILTER as never,
      layout: {
        visibility,
        'text-field': glyphMatch as never,
        'text-font': ['Open Sans Bold'],
        'text-size': 9.5,
        'text-allow-overlap': false,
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
