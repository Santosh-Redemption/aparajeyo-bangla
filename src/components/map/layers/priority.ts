import type { FilterSpecification, LayerSpecification } from 'maplibre-gl';
import { canAlertsEscalate } from '@/config/dataStatus';
import { MAP_TOKENS } from '@/styles/mapTokens';
import { getAlertBadgeImageId } from '../alertBadgeIcons';
import type { MapLayerContext } from './types';

/** Computes the v2 `districts-alert-outline` visibility & filter per SPEC.md §2.4. */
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

  if (ctx.activeLayers.has('priority')) {
    return {
      visibility: 'visible',
      filter: ['>', ['get', 'alertCount'], 0],
    };
  }

  // Escalation: when alerts overlay is off, live critical alerts still outline affected districts
  if (canAlertsEscalate(alertsStatus)) {
    return {
      visibility: 'visible',
      filter: ['==', ['get', 'highestSeverity'], 'Critical'],
    };
  }

  return {
    visibility: 'none',
    filter: ['>', ['get', 'alertCount'], 0],
  };
}

/** Pure MapLibre layer specs for priority alerts (v1 beacons; v2 outlines + glyph badges). */
export function buildPriorityLayers(ctx: MapLayerContext): LayerSpecification[] {
  const showPriority = ctx.activeLayers.has('priority');
  const visibility = showPriority ? 'visible' : 'none';

  if (ctx.uiVersion === 'v2') {
    const tokens = MAP_TOKENS[ctx.theme];
    const outlineState = resolveV2AlertOutlineState(ctx);
    const alertsHidden = ctx.alertsStatus === 'hidden';
    const badgeVisibility = !alertsHidden && showPriority ? 'visible' : 'none';

    return [
      // v2 Alerts Outline — coloured by highest severity token, 2.5px < z8, 3px >= z8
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
          'line-width': ['step', ['zoom'], 2.5, 8, 3],
        },
      } as LayerSpecification,

      // v2 Alerts Badge — distinct geometric shape + glyph (! / ▲ / i) + localized count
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
          'icon-size': 1,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'text-field': ['get', ctx.language === 'bn' ? 'alertCountBn' : 'alertCountEn'],
          'text-font': ['Open Sans Bold'],
          'text-size': 11,
          'text-anchor': 'left',
          'text-offset': [1.05, 0],
          'text-allow-overlap': true,
          'text-ignore-placement': true,
        },
        paint: {
          'text-color': tokens.hudText,
          'text-halo-color': ctx.theme === 'dark' ? '#0f172a' : '#ffffff',
          'text-halo-width': 2,
        },
      } as LayerSpecification,
    ];
  }

  return [
    // Priority Beacons — Outer Halo Ring (v1)
    {
      id: 'priority-beacons-halo',
      type: 'circle',
      source: 'district-centroids',
      filter: ['>', ['get', 'alertCount'], 0],
      layout: { visibility },
      paint: {
        'circle-radius': 17,
        'circle-color': ['get', 'beaconHaloColor'],
        'circle-stroke-width': 1.2,
        'circle-stroke-color': ['get', 'beaconColor'],
        'circle-stroke-opacity': 0.6,
      },
    } as LayerSpecification,

    // Priority Beacons — Inner Color-coded Circular Badge (v1)
    {
      id: 'priority-beacons-circle',
      type: 'circle',
      source: 'district-centroids',
      filter: ['>', ['get', 'alertCount'], 0],
      layout: { visibility },
      paint: {
        'circle-radius': 9.5,
        'circle-color': ['get', 'beaconColor'],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#ffffff',
      },
    } as LayerSpecification,

    // Priority Beacons — Active Alert Count Number (v1)
    {
      id: 'priority-beacons-count',
      type: 'symbol',
      source: 'district-centroids',
      filter: ['>', ['get', 'alertCount'], 0],
      layout: {
        visibility,
        'text-field': ['to-string', ['get', 'alertCount']],
        'text-font': ['Open Sans Bold'],
        'text-size': 11,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': '#ffffff',
      },
    } as LayerSpecification,
  ];
}
