import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createExpression, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import {
  ALERT_CATEGORIES,
  ALERT_SEVERITIES,
  ALERT_SEVERITY_STYLE,
  type AlertCategory,
  type AlertLocationPrecision,
  type AlertOverlayFeatureCollection,
  type AlertPinFeature,
  type AlertSeverity,
  type NewsDaySliceFeatureCollection,
} from '../../src/features/news';
import {
  getAlertClusterPipImageId,
  getAlertPinImageId,
  getAlertSeverityPipImageId,
  getAlertStreetStackImageId,
} from '../../src/components/map/alertIcons';
import { getDataStatus } from '../../src/config/dataStatus';
import {
  CUSTOM_MAP_LAYER_IDS,
  syncMapLayerState,
} from '../../src/components/map/installMapLayers';
import { buildAllMapLayers } from '../../src/components/map/layers';
import {
  prepareNewsPinsAndBlooms,
} from '../../src/components/map/layers/news';
import { resolveNewsCategory } from '../../src/components/map/newsIcons';
import {
  ALERT_PIN_FILTER,
  ALERT_PIN_LAYER_IDS,
  buildAlertBloomGroups,
  buildAlertPinIconImageExpression,
  buildAlertPinLayers,
  buildAlertStreetStackIconImageExpression,
  getAlertLayerFilters,
  prepareAdaptiveDensityAlertFeatures,
  type AlertBloomGroup,
} from '../../src/components/map/layers/alerts';
import { OVERLAY_BLOOM_DIM_OPACITY } from '../../src/components/map/layers/pinGrouping';
import {
  ALERT_PIN_SOURCE_OPTIONS,
  type MapLayerContext,
} from '../../src/components/map/layers/types';
import {
  NEWS_HIT_BBOX_PAD_PX,
  buildHitQueryBbox,
  resolveAlertClickCoordinates,
  resolveAlertSeverityLabel,
} from '../../src/components/map/hooks/useDistrictInteractions';
import { ALERT_SEVERITY_RANK, NATIONAL_ALERT_ANCHOR } from '../../src/lib/alerts';

function makeAlertFeature(
  id: string,
  opts: {
    coords?: [number, number];
    districtId?: string | null;
    category?: string;
    severity?: string;
    precision?: string;
    isHighPriority?: boolean;
    issuedAtEpoch?: number;
    agencyEn?: string;
    agencyBn?: string;
    headlineEn?: string;
    headlineBn?: string;
  } = {}
): AlertPinFeature {
  const coords = opts.coords ?? [90.4125, 23.8103];
  const epoch = opts.issuedAtEpoch ?? 1796702400;
  return {
    type: 'Feature',
    id,
    geometry: {
      type: 'Point',
      coordinates: coords,
    },
    properties: {
      id,
      pin_type: 'alert',
      source_id: 'bmd-cap',
      agency_en: opts.agencyEn ?? 'BMD',
      agency_bn: opts.agencyBn ?? 'আবহাওয়া অধিদপ্তর',
      alert_category: (opts.category ?? 'weather_cyclone') as AlertCategory,
      severity: (opts.severity ?? 'severe') as AlertSeverity,
      urgency: 'immediate',
      certainty: 'observed',
      is_high_priority: opts.isHighPriority ?? false,
      priority_tier: 1,
      district_id: opts.districtId === undefined ? 'BD3026' : opts.districtId,
      affected_district_ids: opts.districtId ? [opts.districtId] : [],
      location_precision: (opts.precision ?? 'Exact') as AlertLocationPrecision,
      issued_at: '2026-12-08T10:00:00+06:00',
      issued_at_epoch: epoch,
      expires_at: null,
      headline_en: opts.headlineEn ?? `Alert ${id}`,
      headline_bn: opts.headlineBn ?? `সতর্কতা ${id}`,
    },
  };
}

function makeFc(features: AlertPinFeature[]): AlertOverlayFeatureCollection {
  return {
    type: 'FeatureCollection',
    metadata: {
      overlay: 'alerts',
      timezone: 'Asia/Dhaka',
      high_priority_only: false,
      total_count: features.length,
    },
    features,
  };
}

function makeCtx(overrides: Partial<MapLayerContext> = {}): MapLayerContext {
  return {
    theme: 'light',
    language: 'en',
    lens: 'map',
    overlays: { alerts: true, labels: 'auto' },
    alertsStatus: 'live',
    hoveredDistrictCode: null,
    selectedDistrictCode: null,
    ...overrides,
  };
}

function evaluateExpr(expr: unknown, properties: Record<string, unknown>): unknown {
  const compiled = createExpression(expr as never, { type: 'string' } as never);
  assert.equal(compiled.result, 'success', `Expression failed to compile: ${JSON.stringify(expr)}`);
  return compiled.value.evaluate({ zoom: 10 }, { type: 1, properties } as never);
}

describe('Alerts Direction 3 13-layer WebGL model', () => {
  it('exposes exact 13 ALERT_PIN_LAYER_IDS in canonical order and keeps ALERT_PIN_FILTER', () => {
    const expectedIds = [
      'alert-clusters',
      'alert-cluster-count',
      'alert-cluster-pip',
      'alert-pins-selected-halo',
      'alert-pins-national',
      'alert-pins-district',
      'alert-pins-exact',
      'alert-pins-severity-pip',
      'alert-pins-street-stack',
      'alert-pins-street-stack-count',
      'alert-pins-mini-orbit-center',
      'alert-pins-mini-orbit-center-count',
      'alert-pins-label',
    ] as const;
    assert.deepEqual(ALERT_PIN_LAYER_IDS, expectedIds);
    assert.deepEqual(ALERT_PIN_FILTER, ['==', ['get', 'pin_type'], 'alert']);

    const layers = buildAlertPinLayers(makeCtx());
    assert.equal(layers.length, 13);
    assert.deepEqual(
      layers.map((l) => l.id),
      expectedIds
    );
  });

  it('uses frosted cluster palette, cluster alert pip filter, exact anchor, and severity pip offsets', () => {
    const lightLayers = buildAlertPinLayers(makeCtx({ theme: 'light' }));
    const darkLayers = buildAlertPinLayers(makeCtx({ theme: 'dark' }));

    const lightCluster = lightLayers.find((l) => l.id === 'alert-clusters') as {
      paint?: Record<string, unknown>;
    };
    const darkCluster = darkLayers.find((l) => l.id === 'alert-clusters') as {
      paint?: Record<string, unknown>;
    };
    assert.equal(lightCluster.paint?.['circle-color'], '#f8fafc');
    assert.equal(lightCluster.paint?.['circle-stroke-color'], '#1e293b');
    assert.equal(darkCluster.paint?.['circle-color'], '#161e27');
    assert.equal(darkCluster.paint?.['circle-stroke-color'], '#cbd5e1');

    const pipClusterLayer = lightLayers.find((l) => l.id === 'alert-cluster-pip') as {
      filter?: unknown;
      layout?: Record<string, unknown>;
    };
    assert.deepEqual(pipClusterLayer.filter, [
      'all',
      ['has', 'point_count'],
      ['==', ['get', 'hasSevere'], true],
    ]);
    assert.equal(pipClusterLayer.layout?.['icon-image'], getAlertClusterPipImageId('light'));

    const exactLayer = lightLayers.find((l) => l.id === 'alert-pins-exact') as {
      layout?: Record<string, unknown>;
    };
    assert.equal(exactLayer.layout?.['icon-anchor'], 'bottom');
    assert.deepEqual(exactLayer.layout?.['icon-offset'], [0, 9.5]);

    const sevPipLayer = lightLayers.find((l) => l.id === 'alert-pins-severity-pip') as {
      layout?: Record<string, unknown>;
    };
    assert.deepEqual(sevPipLayer.layout?.['icon-offset'], [
      'match',
      ['get', 'location_precision'],
      'Exact',
      ['literal', [10.5, -29.5]],
      'National',
      ['literal', [12, -12]],
      ['literal', [11, -11]],
    ]);

    const sevMatch = sevPipLayer.layout?.['icon-image'] as unknown[];
    assert.equal(sevMatch[0], 'match');
    for (const sev of ALERT_SEVERITIES) {
      const idx = sevMatch.indexOf(sev);
      assert.ok(idx > 0);
      assert.equal(sevMatch[idx + 1], getAlertSeverityPipImageId(sev, 'light'));
    }
  });

  it('builds primitive-key concat image expressions matching alertIcons IDs (no giant match trees or array nesting)', () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const precision of ['Exact', 'District-wide', 'National'] as const) {
        const expr = buildAlertPinIconImageExpression(precision, theme);
        assert.equal(expr[0], 'concat');
        assert.ok(!JSON.stringify(expr).includes('"array"'), 'Must not emit nested array expression');
        const slug =
          precision === 'Exact' ? 'exact' : precision === 'National' ? 'national' : 'district';
        assert.deepEqual(expr, [
          'concat',
          'alert-pin-',
          slug,
          '-',
          ['coalesce', ['get', 'alert_category'], 'multi_hazard'],
          '-',
          ['coalesce', ['get', 'severity'], 'moderate'],
          '-',
          theme,
        ]);

        // Spot-check parity with getAlertPinImageId across all 12 categories x 4 severities
        for (const cat of ALERT_CATEGORIES) {
          for (const sev of ALERT_SEVERITIES) {
            const evaluated = evaluateExpr(expr, {
              alert_category: cat,
              severity: sev,
            });
            assert.equal(evaluated, getAlertPinImageId(precision, cat, sev, theme));
          }
        }
        // Fallback when properties are missing
        assert.equal(
          evaluateExpr(expr, {}),
          getAlertPinImageId(precision, 'multi_hazard', 'moderate', theme)
        );
      }

      const stackExpr = buildAlertStreetStackIconImageExpression(theme);
      assert.equal(stackExpr[0], 'concat');
      assert.deepEqual(stackExpr, [
        'concat',
        'alert-street-stack-',
        ['coalesce', ['get', 'alert_category'], 'multi_hazard'],
        '-',
        ['coalesce', ['get', 'severity'], 'moderate'],
        '-',
        theme,
      ]);
      for (const cat of ALERT_CATEGORIES) {
        for (const sev of ALERT_SEVERITIES) {
          assert.equal(
            evaluateExpr(stackExpr, { alert_category: cat, severity: sev }),
            getAlertStreetStackImageId(cat, sev, theme)
          );
        }
      }
    }
  });

  it('consolidates National alerts: 1 solo diamond pin vs 3 street_stack vs 8 mini_orbit_center at NATIONAL_ALERT_ANCHOR', () => {
    // 1 solo National alert -> diamond pin
    const soloFc = makeFc([
      makeAlertFeature('nat-1', {
        precision: 'National',
        districtId: null,
        coords: [90.3563, 23.685],
        severity: 'moderate',
        category: 'agriculture',
      }),
    ]);
    const soloPrepared = prepareAdaptiveDensityAlertFeatures(soloFc);
    const soloGroups = buildAlertBloomGroups(soloFc);
    assert.equal(soloPrepared.features.length, 1);
    assert.equal(soloGroups.size, 0);
    const soloProps = soloPrepared.features[0].properties as unknown as Record<string, unknown>;
    assert.equal(soloProps.alert_node_kind, 'pin');
    assert.equal(soloProps.location_precision, 'National');
    assert.equal(soloProps.colocated_count, 1);
    assert.equal(soloProps.has_high_severity, false);

    // 3 National alerts -> ONE street_stack at NATIONAL_ALERT_ANCHOR
    const stackFc = makeFc([
      makeAlertFeature('nat-1', {
        precision: 'National',
        districtId: null,
        coords: [90.1, 23.1],
        severity: 'minor',
        category: 'fact_check',
      }),
      makeAlertFeature('nat-2', {
        precision: 'National',
        districtId: null,
        coords: [90.5, 24.0],
        severity: 'severe',
        category: 'weather_cyclone',
        isHighPriority: true,
      }),
      makeAlertFeature('nat-3', {
        precision: 'National',
        districtId: null,
        coords: [89.9, 23.5],
        severity: 'moderate',
        category: 'agriculture',
      }),
    ]);
    const stackPrepared = prepareAdaptiveDensityAlertFeatures(stackFc);
    const stackGroups = buildAlertBloomGroups(stackFc);
    assert.equal(stackPrepared.features.length, 1);
    assert.equal(stackGroups.size, 1);
    const stackFeat = stackPrepared.features[0];
    const stackProps = stackFeat.properties as unknown as Record<string, unknown>;
    assert.deepEqual(stackFeat.geometry.coordinates, NATIONAL_ALERT_ANCHOR);
    assert.equal(stackProps.alert_node_kind, 'street_stack');
    assert.equal(stackProps.colocated_count, 3);
    assert.equal(stackProps.severity, 'severe');
    assert.equal(stackProps.alert_category, 'weather_cyclone');
    assert.equal(stackProps.has_high_severity, true);
    const stackGroup = stackGroups.get(String(stackFeat.id)) as AlertBloomGroup;
    assert.ok(stackGroup);
    assert.equal(stackGroup.kind, 'street_fan');
    assert.equal(stackGroup.totalCount, 3);
    assert.equal(stackGroup.highestSeverity, 'severe');
    assert.deepEqual(
      stackGroup.items.map((i) => i.id),
      ['nat-2', 'nat-3', 'nat-1']
    );

    // 8 National alerts -> ONE mini_orbit_center at NATIONAL_ALERT_ANCHOR
    const hubFeatures = Array.from({ length: 8 }, (_, idx) =>
      makeAlertFeature(`nat-${idx + 1}`, {
        precision: 'National',
        districtId: null,
        coords: [90.1 + idx * 0.05, 23.2 + idx * 0.04],
        severity: idx === 5 ? 'extreme' : 'moderate',
        category: idx % 2 === 0 ? 'flood' : 'agriculture',
      })
    );
    const hubFc = makeFc(hubFeatures);
    const hubPrepared = prepareAdaptiveDensityAlertFeatures(hubFc);
    const hubGroups = buildAlertBloomGroups(hubFc);
    assert.equal(hubPrepared.features.length, 1);
    assert.equal(hubGroups.size, 1);
    const hubFeat = hubPrepared.features[0];
    const hubProps = hubFeat.properties as unknown as Record<string, unknown>;
    assert.deepEqual(hubFeat.geometry.coordinates, NATIONAL_ALERT_ANCHOR);
    assert.equal(hubProps.alert_node_kind, 'mini_orbit_center');
    assert.equal(hubProps.colocated_count, 8);
    assert.equal(hubProps.orbit_total_count, 8);
    assert.equal(hubProps.severity, 'extreme');
    assert.equal(hubProps.has_high_severity, true);
    const hubGroup = hubGroups.get(String(hubFeat.id)) as AlertBloomGroup;
    assert.ok(hubGroup);
    assert.equal(hubGroup.kind, 'mini_orbital');
    assert.equal(hubGroup.totalCount, 8);
    assert.equal(hubGroup.items[0].id, 'nat-6');
    assert.equal(hubGroup.categories.length, 2);
  });

  it('groups localized alerts by district_id + collision, sorts canonically, and avoids double counting', () => {
    const features: AlertPinFeature[] = [
      // Same exact coords, different districts -> MUST stay separate
      makeAlertFeature('dist-a', {
        coords: [90.4, 23.8],
        districtId: 'BD3026',
        severity: 'minor',
        precision: 'Exact',
      }),
      makeAlertFeature('dist-b', {
        coords: [90.4, 23.8],
        districtId: 'BD3033',
        severity: 'moderate',
        precision: 'District-wide',
      }),
      // 3 co-located alerts in BD2022 -> street_stack with exact sort order
      makeAlertFeature('cox-c', {
        coords: [91.97, 21.44],
        districtId: 'BD2022',
        severity: 'severe',
        isHighPriority: false,
        issuedAtEpoch: 200,
        category: 'flood',
      }),
      makeAlertFeature('cox-a', {
        coords: [91.9701, 21.4401],
        districtId: 'BD2022',
        severity: 'severe',
        isHighPriority: true,
        issuedAtEpoch: 100,
        category: 'weather_cyclone',
      }),
      makeAlertFeature('cox-b', {
        coords: [91.9702, 21.44],
        districtId: 'BD2022',
        severity: 'severe',
        isHighPriority: true,
        issuedAtEpoch: 300,
        category: 'weather_cyclone',
      }),
      // Tie-break by id asc when rank, priority, and epoch match
      makeAlertFeature('cox-tie-2', {
        coords: [91.97, 21.44],
        districtId: 'BD2022',
        severity: 'moderate',
        isHighPriority: false,
        issuedAtEpoch: 50,
      }),
      makeAlertFeature('cox-tie-1', {
        coords: [91.97, 21.44],
        districtId: 'BD2022',
        severity: 'moderate',
        isHighPriority: false,
        issuedAtEpoch: 50,
      }),
    ];

    const fc = makeFc(features);
    const prepared = prepareAdaptiveDensityAlertFeatures(fc);
    const groups = buildAlertBloomGroups(fc);

    // 2 solo + 1 stack of 5
    assert.equal(prepared.features.length, 3);
    assert.equal(groups.size, 1);

    const totalCount = prepared.features.reduce((sum, f) => {
      const p = f.properties as unknown as Record<string, unknown>;
      return sum + Number(p.colocated_count ?? 1);
    }, 0);
    assert.equal(totalCount, features.length);

    const stack = prepared.features.find(
      (f) => (f.properties as unknown as Record<string, unknown>).alert_node_kind === 'street_stack'
    );
    assert.ok(stack);
    const group = groups.get(String(stack.id));
    assert.ok(group);
    assert.deepEqual(
      group.items.map((i) => i.id),
      ['cox-b', 'cox-a', 'cox-c', 'cox-tie-1', 'cox-tie-2']
    );
    // Verify canonical rank order
    for (let i = 1; i < group.items.length; i++) {
      assert.ok(
        ALERT_SEVERITY_RANK[group.items[i - 1].severity] >=
          ALERT_SEVERITY_RANK[group.items[i].severity]
      );
    }

    // Verify solo pins have accurate has_high_severity flags
    for (const soloId of ['dist-a', 'dist-b']) {
      const f = prepared.features.find((feat) => feat.id === soloId);
      assert.ok(f);
      assert.equal(
        (f.properties as unknown as Record<string, unknown>).has_high_severity,
        false
      );
    }
    assert.equal(
      (stack.properties as unknown as Record<string, unknown>).has_high_severity,
      true
    );

    // Verify ALERT_PIN_SOURCE_OPTIONS clusterProperties expects has_high_severity
    assert.deepEqual(ALERT_PIN_SOURCE_OPTIONS.clusterProperties.hasSevere, [
      'any',
      ['==', ['get', 'has_high_severity'], true],
    ]);
  });

  it('is idempotent, drops non-finite coords, and normalizes unknown category/severity/precision', () => {
    const fc = makeFc([
      makeAlertFeature('valid-unknown', {
        coords: [90.4, 23.8],
        category: 'bogus_category',
        severity: 'catastrophic',
        precision: 'SolarSystem',
      }),
      makeAlertFeature('bad-nan', {
        coords: [Number.NaN, 23.8],
      }),
      makeAlertFeature('bad-inf', {
        coords: [90.4, Number.POSITIVE_INFINITY],
      }),
    ]);

    const once = prepareAdaptiveDensityAlertFeatures(fc);
    assert.equal(once.features.length, 1);
    const props = once.features[0].properties as unknown as Record<string, unknown>;
    assert.equal(props.alert_category, 'multi_hazard');
    assert.equal(props.severity, 'moderate');
    assert.equal(props.location_precision, 'District-wide');
    assert.equal(props.has_high_severity, false);
    assert.equal(props.alert_node_kind, 'pin');

    const twice = prepareAdaptiveDensityAlertFeatures(once);
    assert.deepEqual(twice, once);
  });

  it('applies Soft Dim and excludes active bloom node, and hides when alertsStatus is hidden or overlay off', () => {
    const activeId = 'alert-street-stack:cox-1';
    const filters = getAlertLayerFilters(activeId);
    assert.ok(JSON.stringify(filters.streetStack).includes(activeId));
    assert.ok(JSON.stringify(filters.miniOrbitCenter).includes(activeId));
    assert.ok(JSON.stringify(filters.allUnclustered).includes(activeId));
    assert.notEqual(filters.exact[1], 'all');
    assert.notEqual(filters.severityPip[1], 'all');

    const dimmedLayers = buildAlertPinLayers(makeCtx({ alertBloomActiveId: activeId }));
    const clusters = dimmedLayers.find((l) => l.id === 'alert-clusters') as {
      paint?: Record<string, unknown>;
    };
    const exact = dimmedLayers.find((l) => l.id === 'alert-pins-exact') as {
      paint?: Record<string, unknown>;
    };
    const label = dimmedLayers.find((l) => l.id === 'alert-pins-label') as {
      paint?: Record<string, unknown>;
    };
    assert.equal(clusters.paint?.['circle-stroke-opacity'], OVERLAY_BLOOM_DIM_OPACITY);
    assert.ok(
      Math.abs(Number(exact.paint?.['icon-opacity']) - 0.95 * OVERLAY_BLOOM_DIM_OPACITY) < 1e-6
    );
    assert.ok(
      Math.abs(Number(label.paint?.['text-opacity']) - 0.95 * OVERLAY_BLOOM_DIM_OPACITY) < 1e-6
    );

    const hiddenLayers = buildAlertPinLayers(makeCtx({ alertsStatus: 'hidden' }));
    for (const l of hiddenLayers) {
      assert.equal((l.layout as Record<string, unknown>)?.visibility, 'none');
    }
    const offLayers = buildAlertPinLayers(
      makeCtx({ overlays: { alerts: false, labels: 'auto' } })
    );
    for (const l of offLayers) {
      assert.equal((l.layout as Record<string, unknown>)?.visibility, 'none');
    }
  });

  it('passes MapLibre validateStyleMin with zero errors for light and dark themes', () => {
    for (const theme of ['light', 'dark'] as const) {
      const layers = buildAlertPinLayers(makeCtx({ theme }));
      const style = {
        version: 8 as const,
        glyphs: 'https://example.com/{fontstack}/{range}.pbf',
        sources: {
          'alert-pins': {
            ...ALERT_PIN_SOURCE_OPTIONS,
            data: { type: 'FeatureCollection' as const, features: [] },
          },
        },
        layers,
      };
      const errors = validateStyleMin(style as never);
      assert.deepEqual(
        errors,
        [],
        `validateStyleMin (${theme}) errors: ${errors.map((e) => e.message).join('; ')}`
      );
    }
  });
});

describe('Task 4 sync contracts', () => {
  it('CUSTOM_MAP_LAYER_IDS matches exact layer ID order returned by buildAllMapLayers', () => {
    const layers = buildAllMapLayers(makeCtx());
    const expectedIds =
      getDataStatus('alerts') === 'hidden'
        ? CUSTOM_MAP_LAYER_IDS.filter(
            (id) => id !== 'districts-alert-outline' && id !== 'districts-alert-badge'
          )
        : [...CUSTOM_MAP_LAYER_IDS];
    assert.deepEqual(
      expectedIds,
      layers.map((l) => l.id)
    );
    assert.ok(CUSTOM_MAP_LAYER_IDS.includes('food-pois-group-selected-halo'));
    assert.ok(CUSTOM_MAP_LAYER_IDS.includes('news-pins-group-selected-halo'));
    const hitIdx = CUSTOM_MAP_LAYER_IDS.indexOf('districts-hit');
    const exploredIdx = CUSTOM_MAP_LAYER_IDS.indexOf('districts-explored-fill');
    const weatherFillIdx = CUSTOM_MAP_LAYER_IDS.indexOf('weather-districts-fill');
    assert.ok(hitIdx >= 0 && weatherFillIdx > hitIdx && weatherFillIdx < exploredIdx);
  });

  it('syncMapLayerState sets selected feature-state on rep ID and lazily registers alertFeatures sprites', () => {
    const featureStateCalls: Array<{
      target: { source: string; id: string | number };
      state: Record<string, unknown>;
    }> = [];
    const registeredImages = new Set<string>();

    const makeMockCtx2d = () => ({
      save() {},
      restore() {},
      translate() {},
      scale() {},
      rotate() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      ellipse() {},
      roundRect() {},
      quadraticCurveTo() {},
      bezierCurveTo() {},
      rect() {},
      fill() {},
      stroke() {},
      clip() {},
      clearRect() {},
      fillRect() {},
      strokeRect() {},
      fillText() {},
      drawImage() {},
      setLineDash() {},
      createLinearGradient() {
        return { addColorStop() {} };
      },
      createRadialGradient() {
        return { addColorStop() {} };
      },
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      }),
      measureText: () => ({ width: 8 }),
      canvas: { width: 64, height: 64 },
    });

    const prevDocument = (globalThis as Record<string, unknown>).document;
    const prevPath2D = (globalThis as Record<string, unknown>).Path2D;
    (globalThis as Record<string, unknown>).document = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => makeMockCtx2d(),
      }),
    };
    (globalThis as Record<string, unknown>).Path2D = class MockPath2D {};

    try {
      const mockMap = {
        getLayer: () => undefined,
        getSource: (id: string) =>
          id === 'food-pois' || id === 'alert-pins' ? {} : undefined,
        setFeatureState: (
          target: { source: string; id: string | number },
          state: Record<string, unknown>
        ) => {
          featureStateCalls.push({ target, state });
        },
        hasImage: (id: string) => registeredImages.has(id),
        addImage: (id: string) => {
          registeredImages.add(id);
        },
      };

      const alertFeature = makeAlertFeature('lazy-1', {
        category: 'flood',
        severity: 'severe',
        precision: 'Exact',
      });

      syncMapLayerState(
        mockMap as never,
        makeCtx({
          theme: 'dark',
          selectedFoodPinId: 'street-stack:f1',
          alertFeatures: [alertFeature as unknown as { properties?: Record<string, unknown> | null }],
        })
      );

      assert.deepEqual(featureStateCalls, [
        { target: { source: 'food-pois', id: 'street-stack:f1' }, state: { selected: true } },
      ]);

      assert.ok(
        registeredImages.has(getAlertPinImageId('Exact', 'flood', 'severe', 'dark')),
        'Expected lazy registration of dark-theme exact alert pin sprite'
      );
      assert.ok(
        registeredImages.has(getAlertStreetStackImageId('flood', 'severe', 'dark')),
        'Expected lazy registration of dark-theme alert street-stack sprite'
      );
    } finally {
      if (prevDocument === undefined) {
        delete (globalThis as Record<string, unknown>).document;
      } else {
        (globalThis as Record<string, unknown>).document = prevDocument;
      }
      if (prevPath2D === undefined) {
        delete (globalThis as Record<string, unknown>).Path2D;
      } else {
        (globalThis as Record<string, unknown>).Path2D = prevPath2D;
      }
    }
  });

  it('prepareNewsPinsAndBlooms + other category filter includes unknown raw categories via resolveNewsCategory', () => {
    const fc = {
      type: 'FeatureCollection' as const,
      metadata: {
        date: '2026-12-08',
        timezone: 'Asia/Dhaka',
        total_count: 2,
      },
      features: [
        {
          type: 'Feature' as const,
          id: 'n-unknown',
          geometry: { type: 'Point' as const, coordinates: [90.4125, 23.8103] as [number, number] },
          properties: {
            id: 'n-unknown',
            pin_type: 'news',
            headline_en: 'Unknown topic story',
            headline_bn: 'অজানা বিষয়ের খবর',
            category: 'unknown_topic',
            location_precision: 'Exact',
            district_id: 'BD3026',
            event_time_epoch: 1796702400,
            corroboration_index: 50,
            is_travel_alert: false,
          },
        },
        {
          type: 'Feature' as const,
          id: 'n-unknown-2',
          geometry: { type: 'Point' as const, coordinates: [90.41255, 23.81035] as [number, number] },
          properties: {
            id: 'n-unknown-2',
            pin_type: 'news',
            headline_en: 'Second unknown topic story',
            headline_bn: 'দ্বিতীয় অজানা বিষয়ের খবর',
            category: 'unknown_topic',
            location_precision: 'Exact',
            district_id: 'BD3026',
            event_time_epoch: 1796702500,
            corroboration_index: 60,
            is_travel_alert: false,
          },
        },
      ],
    } as unknown as NewsDaySliceFeatureCollection;

    const categorySet = new Set(['other']);
    const filtered: NewsDaySliceFeatureCollection = {
      ...fc,
      features: fc.features.filter((f) =>
        categorySet.has(resolveNewsCategory(f.properties.category))
      ),
    };
    assert.equal(filtered.features.length, 2);

    const { collection, bloomGroups } = prepareNewsPinsAndBlooms(filtered);
    assert.equal(collection.features.length, 1);
    assert.equal(bloomGroups.size, 1);
    const group = [...bloomGroups.values()][0];
    assert.equal(group.totalCount, 2);
    assert.deepEqual(
      new Set(group.memberIds),
      new Set(['n-unknown', 'n-unknown-2'])
    );
  });

  it('ALERT-1/CORE-5: resolveAlertClickCoordinates returns null for National alerts and point coords for localized alerts', () => {
    const fallback: [number, number] = [90.3563, 23.685];
    assert.equal(
      resolveAlertClickCoordinates('National', 'Point', [90.3563, 23.685], fallback),
      null
    );
    assert.equal(
      resolveAlertClickCoordinates('National', 'Polygon', [], fallback),
      null
    );
    assert.deepEqual(
      resolveAlertClickCoordinates('Exact', 'Point', [91.83, 22.34], fallback),
      [91.83, 22.34]
    );
    assert.deepEqual(
      resolveAlertClickCoordinates('District-wide', 'Point', [90.41, 23.81], fallback),
      [90.41, 23.81]
    );
    assert.deepEqual(
      resolveAlertClickCoordinates('District-wide', 'Polygon', [], fallback),
      fallback
    );
    assert.deepEqual(
      resolveAlertClickCoordinates('Exact', 'Point', [Number.NaN, 23.81], fallback),
      fallback
    );
  });

  it('NEWS-7: buildHitQueryBbox pads point by >= 8px on all sides', () => {
    assert.ok(NEWS_HIT_BBOX_PAD_PX >= 8);
    assert.equal(NEWS_HIT_BBOX_PAD_PX, 10);
    assert.deepEqual(buildHitQueryBbox({ x: 100, y: 200 }, 10), [
      [90, 190],
      [110, 210],
    ]);
    assert.deepEqual(buildHitQueryBbox({ x: 50, y: 60 }, NEWS_HIT_BBOX_PAD_PX), [
      [40, 50],
      [60, 70],
    ]);
  });

  it('ALERT-9: resolveAlertSeverityLabel matches ALERT_SEVERITY_STYLE in BN and EN', () => {
    assert.equal(resolveAlertSeverityLabel('extreme', 'bn'), 'চরম');
    assert.equal(resolveAlertSeverityLabel('severe', 'bn'), 'তীব্র');
    assert.equal(resolveAlertSeverityLabel('moderate', 'bn'), 'মাঝারি');
    assert.equal(resolveAlertSeverityLabel('minor', 'bn'), 'সামান্য');
    assert.equal(resolveAlertSeverityLabel('extreme', 'en'), 'Extreme');
    assert.equal(resolveAlertSeverityLabel('severe', 'en'), 'Severe');
    assert.equal(resolveAlertSeverityLabel('moderate', 'en'), 'Moderate');
    assert.equal(resolveAlertSeverityLabel('minor', 'en'), 'Minor');
    for (const sev of ALERT_SEVERITIES) {
      assert.equal(resolveAlertSeverityLabel(sev, 'bn'), ALERT_SEVERITY_STYLE[sev].label_bn);
      assert.equal(resolveAlertSeverityLabel(sev, 'en'), ALERT_SEVERITY_STYLE[sev].label_en);
    }
  });
});
