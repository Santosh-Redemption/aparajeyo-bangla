import type { LayerSpecification } from 'maplibre-gl';
import { TRAVEL_OVERLAY_SPEC } from '@/features/travel';
import {
  getDataStatus,
  type DataSourceKey,
  type DataSourceStatus,
  type DataStatusMap,
} from '@/config/dataStatus';
import type { MapCopyKey } from '@/i18n/map';
import type { PanelSection } from '@/store/useMapStore';
import { buildDistrictBaseLayers } from '@/components/map/layers/districts';
import { buildFoodLayers } from '@/components/map/layers/food';
import { buildLabelLayers } from '@/components/map/layers/labels';
import { buildNewsLayers } from '@/components/map/layers/news';
import { buildPriorityLayers } from '@/components/map/layers/priority';
import { buildTravelLayers } from '@/components/map/layers/travel';
import { buildWeatherLayers } from '@/components/map/layers/weather';
import type { MapLayerContext } from '@/components/map/layers/types';

export type MapRegistryKind = 'lens' | 'overlay';

export type MapRegistryIcon =
  | 'map'
  | 'utensils'
  | 'newspaper'
  | 'alert-triangle'
  | 'map-pin'
  | 'compass'
  | 'cloud-rain';

export interface MapKeyEntryDescriptor {
  readonly id: string;
  readonly labelKey: MapCopyKey;
  readonly kind: 'alerts' | 'food' | 'weather' | 'travel';
}

export interface MapRegistryEntry {
  readonly id: string;
  readonly kind: MapRegistryKind;
  readonly labelKey: MapCopyKey;
  readonly icon: MapRegistryIcon;
  readonly hueToken: string;
  readonly activeClassName?: string;
  readonly status: DataSourceStatus;
  readonly statusSource?: DataSourceKey;
  readonly layerSpecs: (ctx: MapLayerContext) => LayerSpecification[];
  readonly keyEntries: readonly MapKeyEntryDescriptor[];
  readonly panelSection?: PanelSection;
  readonly filters?: 'food' | 'travel';
}

/**
 * Declarative registry for Map lenses and overlays (`SPEC.md` Chunk 17).
 * Driving `LensDock`, `LayersMenu`, `MapKeyV2`, `DistrictPanelV2` sections, and
 * MapLibre layer installation from this single list keeps UI & layers in sync.
 * Entries with `status === 'hidden'` are omitted everywhere in the UI.
 */
export const MAP_REGISTRY: readonly MapRegistryEntry[] = [
  {
    id: 'map',
    kind: 'lens',
    labelKey: 'lens.map',
    icon: 'map',
    hueToken: '--hud-text',
    activeClassName: 'bg-[var(--hud-text)] text-[var(--bg-primary)]',
    status: 'live',
    layerSpecs: buildDistrictBaseLayers,
    keyEntries: [],
    panelSection: 'overview',
  },
  {
    id: 'news',
    kind: 'lens',
    labelKey: 'lens.news',
    icon: 'newspaper',
    hueToken: '--lens-news',
    activeClassName: 'bg-[var(--lens-news)] text-white dark:text-slate-950',
    status: getDataStatus('news'),
    statusSource: 'news',
    layerSpecs: buildNewsLayers,
    keyEntries: [],
    panelSection: 'news',
  },
  {
    id: 'alerts',
    kind: 'overlay',
    labelKey: 'overlay.alerts',
    icon: 'alert-triangle',
    hueToken: '--alert-high',
    status: getDataStatus('alerts'),
    statusSource: 'alerts',
    layerSpecs: buildPriorityLayers,
    keyEntries: [{ id: 'alerts', labelKey: 'overlay.alerts', kind: 'alerts' }],
    panelSection: 'alerts',
  },
  {
    id: 'labels',
    kind: 'overlay',
    labelKey: 'overlay.labels',
    icon: 'map-pin',
    hueToken: '--hud-text-muted',
    status: 'live',
    layerSpecs: buildLabelLayers,
    keyEntries: [],
  },
  {
    id: 'food',
    kind: 'lens',
    labelKey: 'lens.food',
    icon: 'utensils',
    hueToken: '--lens-food',
    activeClassName: 'bg-[var(--lens-food)] text-white dark:text-slate-950',
    status: getDataStatus('food'),
    statusSource: 'food',
    layerSpecs: buildFoodLayers,
    keyEntries: [{ id: 'food', labelKey: 'lens.food', kind: 'food' }],
    panelSection: 'food',
    filters: 'food',
  },
  {
    id: TRAVEL_OVERLAY_SPEC.id,
    kind: 'lens',
    labelKey: 'lens.travel',
    icon: TRAVEL_OVERLAY_SPEC.icon,
    hueToken: '--lens-travel',
    activeClassName: 'bg-[var(--lens-travel)] text-white dark:text-slate-950',
    status: getDataStatus('travel'),
    statusSource: 'travel',
    layerSpecs: buildTravelLayers,
    keyEntries: [{ id: 'travel', labelKey: 'lens.travel', kind: 'travel' }],
    panelSection: 'travel',
    filters: 'travel',
  },
  {
    id: 'weather',
    kind: 'overlay',
    labelKey: 'lens.weather',
    icon: 'cloud-rain',
    hueToken: '--map-brand',
    status: getDataStatus('weather'),
    statusSource: 'weather',
    layerSpecs: buildWeatherLayers,
    keyEntries: [{ id: 'weather', labelKey: 'lens.weather', kind: 'weather' }],
    panelSection: 'weather',
  },
];

export function resolveRegistryStatus(
  entry: MapRegistryEntry,
  statusOverride?: Partial<DataStatusMap>,
  search?: string | null
): DataSourceStatus {
  if (entry.statusSource) {
    return getDataStatus(entry.statusSource, statusOverride, search);
  }
  return entry.status;
}

/** Visible lenses in dock display order (`Map`, `Food`, `News`, `Travel`), filtering out `hidden`. */
const DOCK_LENS_ORDER: readonly string[] = ['map', 'food', 'news', 'travel'];

export function getVisibleLenses(
  entries: readonly MapRegistryEntry[] = MAP_REGISTRY,
  statusOverride?: Partial<DataStatusMap>,
  search?: string | null
): MapRegistryEntry[] {
  const visible = entries.filter(
    (entry) =>
      entry.kind === 'lens' &&
      resolveRegistryStatus(entry, statusOverride, search) !== 'hidden'
  );
  return [...visible].sort((a, b) => {
    const ia = DOCK_LENS_ORDER.indexOf(a.id);
    const ib = DOCK_LENS_ORDER.indexOf(b.id);
    const rankA = ia === -1 ? Number.MAX_SAFE_INTEGER : ia;
    const rankB = ib === -1 ? Number.MAX_SAFE_INTEGER : ib;
    return rankA - rankB;
  });
}

/** Visible orthogonal overlays (`alerts`, `labels`, ...), filtering out `hidden`. */
export function getVisibleOverlays(
  entries: readonly MapRegistryEntry[] = MAP_REGISTRY,
  statusOverride?: Partial<DataStatusMap>,
  search?: string | null
): MapRegistryEntry[] {
  return entries.filter(
    (entry) =>
      entry.kind === 'overlay' &&
      resolveRegistryStatus(entry, statusOverride, search) !== 'hidden'
  );
}

const PANEL_SECTION_ORDER: readonly PanelSection[] = [
  'overview',
  'weather',
  'alerts',
  'news',
  'food',
  'travel',
];

/** Visible DistrictPanel sections derived from non-hidden registry entries. */
export function getVisiblePanelSections(
  entries: readonly MapRegistryEntry[] = MAP_REGISTRY,
  statusOverride?: Partial<DataStatusMap>,
  search?: string | null
): MapRegistryEntry[] {
  const withSection = entries.filter(
    (entry) =>
      Boolean(entry.panelSection) &&
      resolveRegistryStatus(entry, statusOverride, search) !== 'hidden'
  );
  return [...withSection].sort((a, b) => {
    const ia = PANEL_SECTION_ORDER.indexOf(a.panelSection!);
    const ib = PANEL_SECTION_ORDER.indexOf(b.panelSection!);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
}

/** Active MapKey descriptors based on current `lens` and `overlays`, filtering out `hidden`. */
export function getActiveKeyEntries(
  ctx: Pick<MapLayerContext, 'lens' | 'overlays' | 'alertsStatus'>,
  entries: readonly MapRegistryEntry[] = MAP_REGISTRY,
  statusOverride?: Partial<DataStatusMap>
): MapKeyEntryDescriptor[] {
  const out: MapKeyEntryDescriptor[] = [];
  for (const entry of entries) {
    if (entry.keyEntries.length === 0) continue;
    const effectiveStatus =
      entry.id === 'alerts' && ctx.alertsStatus
        ? ctx.alertsStatus
        : resolveRegistryStatus(entry, statusOverride);
    if (effectiveStatus === 'hidden') continue;

    const isActive =
      entry.kind === 'lens'
        ? ctx.lens === entry.id
        : entry.id === 'alerts'
          ? ctx.overlays.alerts
          : entry.id === 'weather'
            ? Boolean(ctx.overlays.weather)
            : entry.id === 'labels'
              ? ctx.overlays.labels === 'auto'
              : false;

    if (isActive) {
      out.push(...entry.keyEntries);
    }
  }
  return out;
}

/** Collects MapLibre layer specs from all non-hidden registry entries in stacking order. */
export function buildLayersFromRegistry(
  ctx: MapLayerContext,
  entries: readonly MapRegistryEntry[] = MAP_REGISTRY
): LayerSpecification[] {
  return entries.flatMap((entry) =>
    resolveRegistryStatus(entry) === 'hidden' ? [] : entry.layerSpecs(ctx)
  );
}
