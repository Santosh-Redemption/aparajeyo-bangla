import type { FilterSpecification, LayerSpecification } from 'maplibre-gl';
import { MAP_TOKENS } from '@/styles/mapTokens';
import type { MapLayerContext } from './types';

/** Computes the `districts-alert-outline` visibility & filter per SPEC.md §2.4. */
export function resolveV2AlertOutlineState(ctx: MapLayerContext): {
  visibility: 'visible' | 'none';
  filter: FilterSpecification;
} {
  const alertsStatus = ctx.alertsStatus ?? 'sample';
  if (alertsStatus === 'hidden') {
    return {
      visibility: 'none',
      filter: ['>', ['get', 'alertCount'], 0],
    };
  }

  if (ctx.overlays.alerts) {
    return {
      visibility: 'visible',
      filter: ['>', ['get', 'alertCount'], 0],
    };
  }

  return {
    visibility: 'none',
    filter: ['>', ['get', 'alertCount'], 0],
  };
}

/** Pure MapLibre layer specs for priority alerts (district outlines). */
export function buildPriorityLayers(ctx: MapLayerContext): LayerSpecification[] {
  const tokens = MAP_TOKENS[ctx.theme];
  const outlineState = resolveV2AlertOutlineState(ctx);

  return [
    // Alerts Outline — coloured by highest severity token, 2.5px < z8, 3px >= z8
    {
      id: 'districts-alert-outline',
      type: 'line',
      source: 'bangladesh-districts',
      filter: outlineState.filter,
      layout: {
        visibility: outlineState.visibility,
        'line-join': 'round',
        'line-cap': 'round',
      },
      paint: {
        'line-color': [
          'match',
          ['get', 'highestSeverity'],
          'Critical',
          tokens.alertCritical,
          'High',
          tokens.alertHigh,
          'Advisory',
          tokens.alertAdvisory,
          tokens.alertAdvisory,
        ],
        'line-width': ['step', ['zoom'], 1.25, 8, 2],
        'line-opacity': 0.55,
      },
    } as LayerSpecification,
  ];
}
