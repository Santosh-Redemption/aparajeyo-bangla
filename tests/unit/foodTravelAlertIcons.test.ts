import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FOOD_CATEGORIES } from '@/features/food';
import { TRAVEL_CATEGORIES } from '@/features/travel';
import { ALERT_CATEGORIES, ALERT_SEVERITIES } from '@/features/news';
import {
  FOOD_CATEGORY_PIN_FILL,
  FOOD_CATEGORY_SILHOUETTES,
  getFoodCountPillImageId,
  getFoodPinImageId,
  getFoodStreetStackImageId,
  getFoodVideoPipImageId,
  registerFoodDirection3Icons,
  resolveFoodCategory,
} from '@/components/map/foodIcons';
import {
  TRAVEL_CATEGORY_PIN_FILL,
  TRAVEL_CATEGORY_SILHOUETTES,
  getTravelCountPillImageId,
  getTravelPinImageId,
  getTravelStreetStackImageId,
  getTravelVideoPipImageId,
  registerTravelDirection3Icons,
  resolveTravelCategory,
} from '@/components/map/travelIcons';
import {
  ALERT_CATEGORY_SILHOUETTES,
  ALERT_SEVERITY_META_V3,
  ALERT_SEVERITY_PIN_FILL,
  ensureAlertPinIconsForFeatures,
  getAlertClusterPipImageId,
  getAlertCountPillImageId,
  getAlertPinImageId,
  getAlertSeverityPipImageId,
  getAlertStreetStackImageId,
  registerAlertBaseIcons,
  resolveAlertCategory,
  resolveAlertPrecision,
  resolveAlertSeverity,
} from '@/components/map/alertIcons';

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

function contrastAgainstWhite(hex: string): number {
  const lum = relativeLuminance(hex);
  return 1.05 / (lum + 0.05);
}

function withMockCanvas(fn: () => void): void {
  const prevDocument = globalThis.document;
  const prevPath2D = globalThis.Path2D;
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
    fill: noop,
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
    fn();
  } finally {
    (globalThis as Record<string, unknown>).document = prevDocument;
    (globalThis as Record<string, unknown>).Path2D = prevPath2D;
  }
}

describe('Direction 3 Food, Travel, and Alert icon modules', () => {
  it('covers all 9 Food, 10 Travel, and 12 Alert categories with non-empty 24x24 silhouettes', () => {
    assert.equal(FOOD_CATEGORIES.length, 9);
    for (const cat of FOOD_CATEGORIES) {
      const sil = FOOD_CATEGORY_SILHOUETTES[cat];
      assert.ok(sil, `missing food silhouette for ${cat}`);
      assert.equal(sil.viewBox, '0 0 24 24');
      assert.ok(sil.paths.length > 0, `empty paths for food.${cat}`);
      for (const p of sil.paths) {
        assert.ok(p.d.length > 0);
      }
    }

    assert.equal(TRAVEL_CATEGORIES.length, 10);
    for (const cat of TRAVEL_CATEGORIES) {
      const sil = TRAVEL_CATEGORY_SILHOUETTES[cat];
      assert.ok(sil, `missing travel silhouette for ${cat}`);
      assert.equal(sil.viewBox, '0 0 24 24');
      assert.ok(sil.paths.length > 0, `empty paths for travel.${cat}`);
      for (const p of sil.paths) {
        assert.ok(p.d.length > 0);
      }
    }

    assert.equal(ALERT_CATEGORIES.length, 12);
    for (const cat of ALERT_CATEGORIES) {
      const sil = ALERT_CATEGORY_SILHOUETTES[cat];
      assert.ok(sil, `missing alert silhouette for ${cat}`);
      assert.equal(sil.viewBox, '0 0 24 24');
      assert.ok(sil.paths.length > 0, `empty paths for alert.${cat}`);
      for (const p of sil.paths) {
        assert.ok(p.d.length > 0);
      }
    }
  });

  it('meets WCAG AA >= 4.5:1 contrast against #ffffff for all fills in light and dark themes', () => {
    const failures: string[] = [];

    for (const theme of ['light', 'dark'] as const) {
      for (const cat of FOOD_CATEGORIES) {
        const hex = FOOD_CATEGORY_PIN_FILL[theme][cat];
        assert.match(hex, /^#[0-9a-f]{6}$/i);
        const ratio = contrastAgainstWhite(hex);
        if (ratio < 4.5) {
          failures.push(`food.${theme}.${cat} (${hex}): ${ratio.toFixed(2)}:1`);
        }
      }

      for (const cat of TRAVEL_CATEGORIES) {
        const hex = TRAVEL_CATEGORY_PIN_FILL[theme][cat];
        assert.match(hex, /^#[0-9a-f]{6}$/i);
        const ratio = contrastAgainstWhite(hex);
        if (ratio < 4.5) {
          failures.push(`travel.${theme}.${cat} (${hex}): ${ratio.toFixed(2)}:1`);
        }
      }

      for (const sev of ALERT_SEVERITIES) {
        const hex = ALERT_SEVERITY_PIN_FILL[theme][sev];
        assert.match(hex, /^#[0-9a-f]{6}$/i);
        const ratio = contrastAgainstWhite(hex);
        if (ratio < 4.5) {
          failures.push(`alert.${theme}.${sev} (${hex}): ${ratio.toFixed(2)}:1`);
        }
      }
    }

    assert.deepEqual(failures, [], `WCAG AA failures: ${failures.join(', ')}`);
  });

  it('defines exact alert severity metadata glyphs and halos', () => {
    assert.equal(ALERT_SEVERITY_META_V3.extreme.glyph, '!');
    assert.equal(ALERT_SEVERITY_META_V3.extreme.halo, true);
    assert.equal(ALERT_SEVERITY_META_V3.severe.glyph, '!');
    assert.equal(ALERT_SEVERITY_META_V3.severe.halo, true);
    assert.equal(ALERT_SEVERITY_META_V3.moderate.glyph, '▲');
    assert.equal(ALERT_SEVERITY_META_V3.moderate.halo, false);
    assert.equal(ALERT_SEVERITY_META_V3.minor.glyph, 'i');
    assert.equal(ALERT_SEVERITY_META_V3.minor.halo, false);
  });

  it('normalizes unknown, null, undefined, and prototype-key values safely', () => {
    assert.equal(resolveFoodCategory(null), 'other');
    assert.equal(resolveFoodCategory(undefined), 'other');
    assert.equal(resolveFoodCategory('unknown'), 'other');
    assert.equal(resolveFoodCategory('toString'), 'other');
    assert.equal(resolveFoodCategory('__proto__'), 'other');
    assert.equal(resolveFoodCategory('tea_stall'), 'tea_stall');

    assert.equal(resolveTravelCategory(undefined), 'other');
    assert.equal(resolveTravelCategory(null), 'other');
    assert.equal(resolveTravelCategory('unknown'), 'other');
    assert.equal(resolveTravelCategory('constructor'), 'other');
    assert.equal(resolveTravelCategory('island'), 'island');

    assert.equal(resolveAlertCategory('bogus'), 'multi_hazard');
    assert.equal(resolveAlertCategory(null), 'multi_hazard');
    assert.equal(resolveAlertCategory(undefined), 'multi_hazard');
    assert.equal(resolveAlertCategory('toString'), 'multi_hazard');
    assert.equal(resolveAlertCategory('flood'), 'flood');

    assert.equal(resolveAlertSeverity('bogus'), 'moderate');
    assert.equal(resolveAlertSeverity(null), 'moderate');
    assert.equal(resolveAlertSeverity(undefined), 'moderate');
    assert.equal(resolveAlertSeverity('valueOf'), 'moderate');
    assert.equal(resolveAlertSeverity('extreme'), 'extreme');

    assert.equal(resolveAlertPrecision(null), 'District-wide');
    assert.equal(resolveAlertPrecision(undefined), 'District-wide');
    assert.equal(resolveAlertPrecision('bogus'), 'District-wide');
    assert.equal(resolveAlertPrecision('Exact'), 'Exact');
    assert.equal(resolveAlertPrecision('District-wide'), 'District-wide');
    assert.equal(resolveAlertPrecision('National'), 'National');
  });

  it('builds deterministic theme-aware image IDs across Food, Travel, and Alerts', () => {
    assert.equal(getFoodPinImageId('restaurant', 'light'), 'food-pin-restaurant-light');
    assert.equal(getFoodStreetStackImageId('cafe', 'dark'), 'food-street-stack-cafe-dark');
    assert.equal(getFoodVideoPipImageId('light'), 'food-video-pip-light');
    assert.equal(getFoodCountPillImageId('dark'), 'food-count-pill-dark');

    assert.equal(getTravelPinImageId('island', 'dark'), 'travel-pin-island-dark');
    assert.equal(getTravelStreetStackImageId('river_haor', 'light'), 'travel-street-stack-river_haor-light');
    assert.equal(getTravelVideoPipImageId('dark'), 'travel-video-pip-dark');
    assert.equal(getTravelCountPillImageId('light'), 'travel-count-pill-light');

    assert.equal(
      getAlertPinImageId('Exact', 'flood', 'severe', 'light'),
      'alert-pin-exact-flood-severe-light'
    );
    assert.equal(
      getAlertPinImageId('District-wide', 'cyber', 'moderate', 'dark'),
      'alert-pin-district-cyber-moderate-dark'
    );
    assert.equal(
      getAlertPinImageId('National', 'multi_hazard', 'extreme', 'light'),
      'alert-pin-national-multi_hazard-extreme-light'
    );
    assert.equal(
      getAlertStreetStackImageId('power', 'severe', 'dark'),
      'alert-street-stack-power-severe-dark'
    );
    assert.equal(getAlertSeverityPipImageId('extreme', 'light'), 'alert-sev-pip-extreme-light');
    assert.equal(getAlertCountPillImageId('dark'), 'alert-count-pill-dark');
    assert.equal(getAlertClusterPipImageId('light'), 'alert-cluster-pip-light');
  });

  it('is a safe no-op in Node without document / Path2D', () => {
    const stubMap = {
      hasImage: () => false,
      addImage: () => {
        throw new Error('should not call addImage without document');
      },
    };
    assert.doesNotThrow(() => registerFoodDirection3Icons(stubMap as never, 'light'));
    assert.doesNotThrow(() => registerTravelDirection3Icons(stubMap as never, 'dark'));
    assert.doesNotThrow(() => registerAlertBaseIcons(stubMap as never, 'light'));
    assert.doesNotThrow(() =>
      ensureAlertPinIconsForFeatures(
        stubMap as never,
        [{ properties: { location_precision: 'Exact', alert_category: 'flood', severity: 'severe' } }],
        'light'
      )
    );
  });

  it('registers Food and Travel Direction 3 icons idempotently at pixelRatio 2', () => {
    withMockCanvas(() => {
      const added = new Map<string, { data: ImageData; options?: { pixelRatio?: number } }>();
      let addCalls = 0;
      const stubMap = {
        hasImage: (id: string) => added.has(id),
        addImage: (id: string, data: ImageData, options?: { pixelRatio?: number }) => {
          addCalls++;
          added.set(id, { data, options });
        },
      };

      registerFoodDirection3Icons(stubMap as never, 'light');
      const foodCount = addCalls;
      assert.equal(foodCount, FOOD_CATEGORIES.length * 2 + 2);
      assert.equal(added.get('food-pin-restaurant-light')?.data.width, 88);
      assert.equal(added.get('food-pin-restaurant-light')?.data.height, 100);
      assert.equal(added.get('food-pin-restaurant-light')?.options?.pixelRatio, 2);
      assert.equal(added.get('food-video-pip-light')?.data.width, 28);
      assert.equal(added.get('food-count-pill-light')?.data.width, 48);

      registerFoodDirection3Icons(stubMap as never, 'light');
      assert.equal(addCalls, foodCount, 'second food registration must be idempotent');

      registerTravelDirection3Icons(stubMap as never, 'dark');
      const afterTravel = addCalls;
      assert.equal(afterTravel - foodCount, TRAVEL_CATEGORIES.length * 2 + 2);
      assert.equal(added.get('travel-pin-island-dark')?.options?.pixelRatio, 2);
      registerTravelDirection3Icons(stubMap as never, 'dark');
      assert.equal(addCalls, afterTravel, 'second travel registration must be idempotent');
    });
  });

  it('registers Alert base icons lazily (< 20) and feature sprites idempotently', () => {
    withMockCanvas(() => {
      const added = new Map<string, { data: ImageData; options?: { pixelRatio?: number } }>();
      let addCalls = 0;
      const stubMap = {
        hasImage: (id: string) => added.has(id),
        addImage: (id: string, data: ImageData, options?: { pixelRatio?: number }) => {
          addCalls++;
          added.set(id, { data, options });
        },
      };

      registerAlertBaseIcons(stubMap as never, 'light');
      const baseCount = addCalls;
      assert.ok(baseCount > 0 && baseCount < 20, `expected < 20 base alert icons, got ${baseCount}`);
      assert.ok(added.has('alert-count-pill-light'));
      assert.ok(added.has('alert-cluster-pip-light'));
      for (const sev of ALERT_SEVERITIES) {
        assert.ok(added.has(getAlertSeverityPipImageId(sev, 'light')));
      }
      registerAlertBaseIcons(stubMap as never, 'light');
      assert.equal(addCalls, baseCount, 'second registerAlertBaseIcons call must be idempotent');

      const sampleFeatures = [
        {
          properties: {
            location_precision: 'Exact',
            alert_category: 'flood',
            severity: 'severe',
          },
        },
        {
          properties: {
            location_precision: 'National',
            alert_category: 'weather_cyclone',
            severity: 'extreme',
          },
        },
        {
          // Unknown/null fields must normalize cleanly instead of throwing or registering bogus IDs
          properties: {
            location_precision: null,
            alert_category: 'unknown_future',
            severity: 'weird',
          },
        },
      ];

      ensureAlertPinIconsForFeatures(stubMap as never, sampleFeatures, 'light');
      const afterFirstEnsure = addCalls;
      assert.ok(added.has('alert-pin-exact-flood-severe-light'));
      assert.ok(added.has('alert-street-stack-flood-severe-light'));
      assert.ok(added.has('alert-pin-national-weather_cyclone-extreme-light'));
      assert.ok(added.has('alert-street-stack-weather_cyclone-extreme-light'));
      assert.ok(added.has('alert-pin-district-multi_hazard-moderate-light'));
      assert.ok(added.has('alert-street-stack-multi_hazard-moderate-light'));
      assert.equal(added.get('alert-pin-national-weather_cyclone-extreme-light')?.data.width, 92);
      assert.equal(added.get('alert-pin-national-weather_cyclone-extreme-light')?.options?.pixelRatio, 2);

      // Idempotency check
      ensureAlertPinIconsForFeatures(stubMap as never, sampleFeatures, 'light');
      assert.equal(
        addCalls,
        afterFirstEnsure,
        'calling ensureAlertPinIconsForFeatures twice must add 0 duplicate images'
      );
    });
  });
});
