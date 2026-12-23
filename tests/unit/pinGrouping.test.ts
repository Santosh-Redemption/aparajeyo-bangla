import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLOSE_NEIGHBOR_DEG,
  EXACT_COLLISION_DEG,
  MAX_SPREAD_GROUP_SIZE,
  NEIGHBOR_RADIUS_DEG,
  OVERLAY_BLOOM_DIM_OPACITY,
  buildMemberRepMap,
  computeAdaptiveDensityScales,
  groupColocatedPoints,
} from '@/components/map/layers/pinGrouping';
import {
  drawDirection3ClusterAlertPip,
  drawDirection3CountPill,
  drawDirection3Pin,
  drawDirection3SeverityPip,
  drawDirection3StreetStack,
  drawDirection3VideoPip,
  type PinSilhouette,
} from '@/components/map/pinCanvasPrimitives';

interface SamplePoint {
  id: string;
  bucket: string;
  coords: readonly [number, number] | null;
}

const SAMPLE_SILHOUETTE: PinSilhouette = {
  viewBox: '0 0 24 24',
  paths: [
    { d: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z', fillRule: 'evenodd' },
  ],
};

describe('pinGrouping shared spatial-grid utilities', () => {
  it('exports expected grouping and dimming constants', () => {
    assert.equal(EXACT_COLLISION_DEG, 0.0005);
    assert.equal(NEIGHBOR_RADIUS_DEG, 0.012);
    assert.equal(CLOSE_NEIGHBOR_DEG, 0.0035);
    assert.equal(MAX_SPREAD_GROUP_SIZE, 6);
    assert.equal(OVERLAY_BLOOM_DIM_OPACITY, 0.26);
  });

  it('groups identical and near-identical coordinates within matching bucketKey only', () => {
    const items: SamplePoint[] = [
      { id: 'a', bucket: 'BD3026', coords: [90.375, 23.745] },
      { id: 'b', bucket: 'BD3026', coords: [90.3752, 23.7451] }, // ~0.00022 deg away
      { id: 'c', bucket: 'BD3033', coords: [90.375, 23.745] }, // same coords, different bucket
      { id: 'd', bucket: 'BD3026', coords: [90.376, 23.745] }, // 0.001 deg away (> 0.0005)
    ];

    const groups = groupColocatedPoints(
      items,
      (item) => item.coords,
      (item) => item.bucket
    );

    assert.equal(groups.length, 3);
    const merged = groups.find((g) => g.items.length === 2);
    assert.ok(merged, 'expected a group with 2 near-identical items in same bucket');
    assert.equal(merged.bucketKey, 'BD3026');
    assert.deepEqual(
      merged.items.map((i) => i.id).sort(),
      ['a', 'b']
    );
    assert.ok(Math.abs(merged.lng - 90.3751) < 1e-9);
    assert.ok(Math.abs(merged.lat - 23.74505) < 1e-9);

    const otherBucket = groups.find((g) => g.bucketKey === 'BD3033');
    assert.ok(otherBucket);
    assert.deepEqual(
      otherBucket.items.map((i) => i.id),
      ['c']
    );
  });

  it('re-indexes group cell keys when the running centroid crosses a cell boundary', () => {
    const items: SamplePoint[] = [
      { id: 'p1', bucket: 'BD3026', coords: [0.00049, 23.7] },
      { id: 'p2', bucket: 'BD3026', coords: [0.00095, 23.7] },
      { id: 'p3', bucket: 'BD3026', coords: [0.00110, 23.7] },
    ];

    const groups = groupColocatedPoints(
      items,
      (item) => item.coords,
      (item) => item.bucket,
      0.0005
    );

    assert.equal(groups.length, 1);
    assert.deepEqual(
      groups[0].items.map((i) => i.id),
      ['p1', 'p2', 'p3']
    );
  });

  it('drops items with null or non-finite coordinates without throwing', () => {
    const items: SamplePoint[] = [
      { id: 'valid', bucket: 'B1', coords: [90.4, 23.7] },
      { id: 'null', bucket: 'B1', coords: null },
      { id: 'nan-lng', bucket: 'B1', coords: [Number.NaN, 23.7] },
      { id: 'nan-lat', bucket: 'B1', coords: [90.4, Number.NaN] },
      { id: 'inf', bucket: 'B1', coords: [Number.POSITIVE_INFINITY, 23.7] },
      { id: 'neg-inf', bucket: 'B1', coords: [90.4, Number.NEGATIVE_INFINITY] },
    ];

    const groups = groupColocatedPoints(
      items,
      (item) => item.coords,
      (item) => item.bucket
    );

    assert.equal(groups.length, 1);
    assert.deepEqual(
      groups[0].items.map((i) => i.id),
      ['valid']
    );
  });

  it('computes adaptive density scales across isolated, neighbor, and close-neighbor thresholds', () => {
    // Cluster 0: isolated
    // Cluster 1: 1 neighbor within 0.012 but > 0.0035 (0.008 deg)
    // Cluster 2: 2 neighbors within 0.012 (all > 0.0035 from center)
    // Cluster 3: 4+ neighbors within 0.012 (all > 0.0035 from center)
    // Cluster 4: 1 close neighbor within 0.0035 (0.002 deg)
    const anchors: [number, number][] = [
      [88.5, 21.0], // 0: isolated -> 1

      [89.0, 22.0], // 1: 1 neighbor -> 0.86
      [89.008, 22.0], // 2: 1 neighbor -> 0.86

      [90.0, 23.0], // 3: center with 2 neighbors -> 0.72
      [90.008, 23.0], // 4: sees 3 (0.008), 5 (0.016 > 0.012) -> 0.86
      [89.992, 23.0], // 5: sees 3 (0.008) -> 0.86

      [91.0, 24.0], // 6: center with 4 neighbors -> 0.58
      [91.008, 24.0], // 7
      [90.992, 24.0], // 8
      [91.0, 24.008], // 9
      [91.0, 23.992], // 10

      [92.0, 25.0], // 11: close pair -> 0.58
      [92.002, 25.0], // 12: close pair -> 0.58
    ];

    const scales = computeAdaptiveDensityScales(anchors);
    assert.equal(scales.length, anchors.length);
    assert.equal(scales[0], 1);
    assert.equal(scales[1], 0.86);
    assert.equal(scales[2], 0.86);
    assert.equal(scales[3], 0.72);
    assert.equal(scales[6], 0.58);
    assert.equal(scales[11], 0.58);
    assert.equal(scales[12], 0.58);
  });

  it('builds member-to-representative map for both rep IDs and colocated_member_ids', () => {
    const features = [
      {
        id: 'rep-1',
        properties: {
          id: 'rep-1',
          colocated_member_ids: ['rep-1', 'm-2', 'm-3'],
        },
      },
      {
        id: 42,
        properties: {
          colocated_member_ids: JSON.stringify(['42', 'm-4']),
        },
      },
      {
        id: 'solo',
        properties: {},
      },
    ];

    const map = buildMemberRepMap(features);
    assert.equal(map.get('rep-1'), 'rep-1');
    assert.equal(map.get('m-2'), 'rep-1');
    assert.equal(map.get('m-3'), 'rep-1');
    assert.equal(map.get('42'), '42');
    assert.equal(map.get('m-4'), '42');
    assert.equal(map.get('solo'), 'solo');
    assert.equal(map.get('missing'), undefined);
  });

  it('produces deterministic output across repeated runs', () => {
    const items: SamplePoint[] = [];
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 200; i++) {
      const cluster = i % 20;
      const baseLng = 89.5 + (cluster % 5) * 0.4;
      const baseLat = 22.0 + Math.floor(cluster / 5) * 0.4;
      items.push({
        id: `p-${i}`,
        bucket: `BD${cluster % 4}`,
        coords: [baseLng + rand() * 0.002, baseLat + rand() * 0.002],
      });
    }

    const firstGroups = groupColocatedPoints(items, (i) => i.coords, (i) => i.bucket);
    const secondGroups = groupColocatedPoints(items, (i) => i.coords, (i) => i.bucket);
    assert.deepEqual(firstGroups, secondGroups);

    const anchors = firstGroups.map((g) => [g.lng, g.lat] as const);
    assert.deepEqual(
      computeAdaptiveDensityScales(anchors),
      computeAdaptiveDensityScales(anchors)
    );
  });

  it('groups and scales 5,000 points across Bangladesh bbox in under 150ms without dropping items', () => {
    const count = 5000;
    const items: SamplePoint[] = new Array(count);
    let seed = 424242;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < count; i++) {
      // Mix dense urban hotspots with spread points
      const dense = i % 5 === 0;
      const lng = dense ? 90.35 + rand() * 0.08 : 88.0 + rand() * 4.7;
      const lat = dense ? 23.7 + rand() * 0.08 : 20.6 + rand() * 6.0;
      items[i] = {
        id: `poi-${i}`,
        bucket: `BD${i % 8}`,
        coords: [lng, lat],
      };
    }

    const t0 = performance.now();
    const groups = groupColocatedPoints(items, (i) => i.coords, (i) => i.bucket);
    const anchors = groups.map((g) => [g.lng, g.lat] as const);
    const scales = computeAdaptiveDensityScales(anchors);
    const elapsedMs = performance.now() - t0;

    const totalItems = groups.reduce((sum, g) => sum + g.items.length, 0);
    assert.equal(totalItems, count);
    assert.equal(scales.length, groups.length);
    assert.ok(
      elapsedMs < 150,
      `expected 5,000-point grouping + adaptive scale < 150ms, got ${elapsedMs.toFixed(2)}ms`
    );
  });
});

describe('pinCanvasPrimitives', () => {
  it('returns null safely in Node when document / Path2D are unavailable', () => {
    assert.equal(
      drawDirection3Pin({
        shape: 'Exact',
        fill: '#c2410c',
        rim: '#ffffff',
        silhouette: SAMPLE_SILHOUETTE,
        theme: 'light',
      }),
      null
    );
    assert.equal(
      drawDirection3StreetStack({
        fill: '#c2410c',
        rim: '#ffffff',
        silhouette: SAMPLE_SILHOUETTE,
        theme: 'light',
      }),
      null
    );
    assert.equal(drawDirection3CountPill('light'), null);
    assert.equal(drawDirection3VideoPip('dark'), null);
    assert.equal(drawDirection3SeverityPip('!', '#b91c1c', '#ffffff'), null);
    assert.equal(drawDirection3ClusterAlertPip('light'), null);
  });

  it('draws pixelRatio:2 dimensions and preserves evenodd fillRule with mocked canvas', () => {
    const prevDocument = globalThis.document;
    const prevPath2D = globalThis.Path2D;
    const fillRules: (CanvasFillRule | undefined)[] = [];
    const noop = () => {};
    const makeCtx = (canvas: { width: number; height: number }) => ({
      clearRect: noop,
      save: noop,
      restore: noop,
      scale: noop,
      translate: noop,
      rotate: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: noop,
      bezierCurveTo: noop,
      arc: noop,
      rect: noop,
      fillRect: noop,
      fillText: noop,
      fill: (_path?: unknown, rule?: CanvasFillRule) => {
        fillRules.push(rule);
      },
      stroke: noop,
      drawImage: noop,
      getImageData: () => ({
        width: canvas.width,
        height: canvas.height,
        data: new Uint8ClampedArray(canvas.width * canvas.height * 4),
      }),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineJoin: 'round',
      lineCap: 'round',
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
    });

    try {
      (globalThis as Record<string, unknown>).Path2D = class MockPath2D {};
      (globalThis as Record<string, unknown>).document = {
        createElement: () => {
          const canvas = {
            width: 0,
            height: 0,
            getContext: () => makeCtx(canvas),
          };
          return canvas;
        },
      };

      const exact = drawDirection3Pin({
        shape: 'Exact',
        fill: '#c2410c',
        rim: '#ffffff',
        silhouette: SAMPLE_SILHOUETTE,
        theme: 'light',
        halo: true,
      });
      assert.equal(exact?.width, 88);
      assert.equal(exact?.height, 100);

      const district = drawDirection3Pin({
        shape: 'District-wide',
        fill: '#b45309',
        rim: '#ffffff',
        silhouette: SAMPLE_SILHOUETTE,
        theme: 'dark',
      });
      assert.equal(district?.width, 88);
      assert.equal(district?.height, 88);

      const national = drawDirection3Pin({
        shape: 'National',
        fill: '#b91c1c',
        rim: '#ffffff',
        silhouette: SAMPLE_SILHOUETTE,
        theme: 'light',
      });
      assert.equal(national?.width, 92);
      assert.equal(national?.height, 92);

      const stack = drawDirection3StreetStack({
        fill: '#047857',
        rim: '#ffffff',
        silhouette: SAMPLE_SILHOUETTE,
        theme: 'light',
      });
      assert.equal(stack?.width, 88);
      assert.equal(stack?.height, 88);

      const pill = drawDirection3CountPill('light');
      assert.equal(pill?.width, 48);
      assert.equal(pill?.height, 30);

      const videoPip = drawDirection3VideoPip('dark');
      assert.equal(videoPip?.width, 28);
      assert.equal(videoPip?.height, 28);

      const sevPip = drawDirection3SeverityPip('▲', '#b45309', '#ffffff');
      assert.equal(sevPip?.width, 30);
      assert.equal(sevPip?.height, 30);

      const clusterPip = drawDirection3ClusterAlertPip('light');
      assert.equal(clusterPip?.width, 24);
      assert.equal(clusterPip?.height, 24);

      assert.ok(
        fillRules.includes('evenodd'),
        'expected evenodd fillRule to be forwarded for cutout silhouettes'
      );
    } finally {
      (globalThis as Record<string, unknown>).document = prevDocument;
      (globalThis as Record<string, unknown>).Path2D = prevPath2D;
    }
  });
});
