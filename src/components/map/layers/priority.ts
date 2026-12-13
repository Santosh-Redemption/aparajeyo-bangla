import type { FilterSpecification, LayerSpecification } from 'maplibre-gl';
import { MAP_TOKENS } from '@/styles/mapTokens';
import { getAlertBadgeImageId } from '../alertBadgeIcons';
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

/** Pure MapLibre layer specs for priority alerts (district outlines + glyph badges). */
export function buildPriorityLayers(ctx: MapLayerContext): LayerSpecification[] {
  const tokens = MAP_TOKENS[ctx.theme];
  const outlineState = resolveV2AlertOutlineState(ctx);
  const alertsHidden = ctx.alertsStatus === 'hidden';
  const badgeVisibility = !alertsHidden && ctx.overlays.alerts ? 'visible' : 'none';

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

    // Alerts Badge — distinct geometric shape + glyph (! / ▲ / i) + localized count
    {
      id: 'districts-alert-badge',
      type: 'symbol',
      source: 'district-centroids',
      filter: ['>', ['get', 'alertCount'], 0],
      layout: {
        visibility: badgeVisibility,
        'icon-image': [
          'match',
          ['get', 'highestSeverity'],
          'Critical',
          getAlertBadgeImageId('Critical', ctx.theme),
          'High',
          getAlertBadgeImageId('High', ctx.theme),
          'Advisory',
          getAlertBadgeImageId('Advisory', ctx.theme),
          getAlertBadgeImageId('Advisory', ctx.theme),
        ],
        'icon-size': 0.85,
        'icon-allow-overlap': false,
        'text-field': ['get', ctx.language === 'bn' ? 'alertCountBn' : 'alertCountEn'],
        'text-font': ['Open Sans Bold'],
        'text-size': 10,
        'text-anchor': 'left',
        'text-offset': [0.95, 0],
        'text-allow-overlap': false,
      },
      paint: {
        'text-color': tokens.hudText,
        'text-halo-color': ctx.theme === 'dark' ? '#0f172a' : '#ffffff',
        'text-halo-width': 2,
      },
    } as LayerSpecification,
  ];
}
