import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  countActiveFilters,
  resolveLayersButtonIndicator,
  type LensFilterState,
} from '../../src/components/hud/lensFilters';

const clean: LensFilterState = {
  lens: 'map',
  overlays: { alerts: false },
  foodCategories: [],
  foodHasVideoOnly: false,
  foodDistrictPcode: null,
  foodSort: 'default',
  travelCategories: [],
  travelSeasons: [],
  travelHasVideoOnly: false,
  travelShowNewsAlerts: true,
  travelDistrictPcode: null,
  travelSort: 'default',
  alertCategories: [],
  alertSeverities: [],
  alertHighPriorityOnly: false,
  alertShowNational: true,
};

describe('Active filter count for the phone Layers badge', () => {
  it('is zero for untouched lenses', () => {
    for (const lens of ['map', 'food', 'travel', 'news']) {
      assert.equal(countActiveFilters({ ...clean, lens }), 0);
    }
    assert.equal(countActiveFilters({ ...clean, overlays: { alerts: true } }), 0);
  });

  it('counts only the lens on show', () => {
    const state = { ...clean, foodCategories: ['a', 'b'], foodHasVideoOnly: true };
    assert.equal(countActiveFilters({ ...state, lens: 'food' }), 3);
    assert.equal(countActiveFilters({ ...state, lens: 'travel' }), 0);
  });

  it('counts hiding travel disruptions and national alerts', () => {
    assert.equal(
      countActiveFilters({ ...clean, lens: 'travel', travelShowNewsAlerts: false }),
      1
    );
    assert.equal(
      countActiveFilters({ ...clean, overlays: { alerts: true }, alertShowNational: false }),
      1
    );
  });
});

describe('FoodFilterStripV2 More popover layout (LIVE-2)', () => {
  it('LIVE-2: Food More popover scrolls cleanly without capping categories to 260px behind sort controls', () => {
    const src = readFileSync(
      new URL('../../src/components/hud/FoodFilterStripV2.tsx', import.meta.url),
      'utf8'
    );

    assert.equal(src.includes('md:max-h-[260px]'), false);
    assert.equal(src.includes('md:overflow-y-auto'), true);
    assert.match(src, /<div\s+key=\{group\.id\}\s+className="[^"]*shrink-0[^"]*"/);
  });
});

describe('resolveLayersButtonIndicator and eager LayersMenu imports', () => {
  it('highlights mobile Layers button with lens color for Travel and Food when no filters are active', () => {
    assert.deepEqual(
      resolveLayersButtonIndicator({
        isMobile: true,
        lens: 'travel',
        overlays: { alerts: false },
        showExploredLayer: false,
        lensFailed: false,
        filterCount: 0,
      }),
      {
        active: true,
        showDot: true,
        dotColor: 'var(--lens-travel)',
        badgeCount: 0,
      }
    );

    assert.deepEqual(
      resolveLayersButtonIndicator({
        isMobile: true,
        lens: 'food',
        overlays: { alerts: false },
        showExploredLayer: false,
        lensFailed: false,
        filterCount: 0,
      }),
      {
        active: true,
        showDot: true,
        dotColor: 'var(--lens-food)',
        badgeCount: 0,
      }
    );
  });

  it('does not highlight desktop Layers button for Travel/Food lenses or Alerts overlay alone', () => {
    assert.deepEqual(
      resolveLayersButtonIndicator({
        isMobile: false,
        lens: 'travel',
        overlays: { alerts: false },
        showExploredLayer: false,
        lensFailed: false,
        filterCount: 2,
      }),
      {
        active: false,
        showDot: false,
        dotColor: null,
        badgeCount: 0,
      }
    );

    assert.deepEqual(
      resolveLayersButtonIndicator({
        isMobile: false,
        lens: 'map',
        overlays: { alerts: true },
        showExploredLayer: false,
        lensFailed: false,
        filterCount: 0,
      }),
      {
        active: false,
        showDot: false,
        dotColor: null,
        badgeCount: 0,
      }
    );
  });

  it('highlights both desktop and mobile Layers button with brand dot when Explored districts is on and hides dot when mobile badge is shown', () => {
    assert.deepEqual(
      resolveLayersButtonIndicator({
        isMobile: false,
        lens: 'map',
        overlays: { alerts: false },
        showExploredLayer: true,
        lensFailed: false,
        filterCount: 0,
      }),
      {
        active: true,
        showDot: true,
        dotColor: 'var(--map-brand)',
        badgeCount: 0,
      }
    );

    assert.deepEqual(
      resolveLayersButtonIndicator({
        isMobile: true,
        lens: 'map',
        overlays: { alerts: false },
        showExploredLayer: true,
        lensFailed: false,
        filterCount: 0,
      }),
      {
        active: true,
        showDot: true,
        dotColor: 'var(--map-brand)',
        badgeCount: 0,
      }
    );

    assert.deepEqual(
      resolveLayersButtonIndicator({
        isMobile: true,
        lens: 'travel',
        overlays: { alerts: false },
        showExploredLayer: true,
        lensFailed: false,
        filterCount: 3,
      }),
      {
        active: true,
        showDot: false,
        dotColor: 'var(--lens-travel)',
        badgeCount: 3,
      }
    );
  });

  it('prioritizes critical dot color for failed mobile lens fetches even when badge is shown', () => {
    assert.deepEqual(
      resolveLayersButtonIndicator({
        isMobile: true,
        lens: 'travel',
        overlays: { alerts: false },
        showExploredLayer: false,
        lensFailed: true,
        filterCount: 2,
      }),
      {
        active: true,
        showDot: true,
        dotColor: 'var(--alert-critical)',
        badgeCount: 2,
      }
    );

    assert.deepEqual(
      resolveLayersButtonIndicator({
        isMobile: true,
        lens: 'travel',
        overlays: { alerts: false },
        showExploredLayer: false,
        lensFailed: true,
        filterCount: 0,
      }),
      {
        active: true,
        showDot: true,
        dotColor: 'var(--alert-critical)',
        badgeCount: 0,
      }
    );
  });

  it('highlights mobile Layers button with critical dot when Alerts overlay is active and filterCount is 0', () => {
    assert.deepEqual(
      resolveLayersButtonIndicator({
        isMobile: true,
        lens: 'map',
        overlays: { alerts: true },
        showExploredLayer: false,
        lensFailed: false,
        filterCount: 0,
      }),
      {
        active: true,
        showDot: true,
        dotColor: 'var(--alert-critical)',
        badgeCount: 0,
      }
    );
  });

  it('highlights mobile Layers button with brand dot when Weather is active on non-map lenses', () => {
    assert.deepEqual(
      resolveLayersButtonIndicator({
        isMobile: true,
        lens: 'news',
        overlays: { alerts: false, weather: true },
        showExploredLayer: false,
        lensFailed: false,
        filterCount: 0,
      }),
      {
        active: true,
        showDot: true,
        dotColor: 'var(--map-brand)',
        badgeCount: 0,
      }
    );

    assert.deepEqual(
      resolveLayersButtonIndicator({
        isMobile: true,
        lens: 'news',
        overlays: { alerts: false, weather: true },
        weatherHidden: true,
        showExploredLayer: false,
        lensFailed: false,
        filterCount: 0,
      }),
      {
        active: false,
        showDot: false,
        dotColor: null,
        badgeCount: 0,
      }
    );
  });

  it('statically imports mobile filter strips in LayersMenu to avoid blank flash on open', () => {
    const src = readFileSync(
      new URL('../../src/components/hud/LayersMenu.tsx', import.meta.url),
      'utf8'
    );
    assert.equal(/dynamic\(\s*\(\)\s*=>\s*import\(['"]\.\/(Food|Travel|Alerts)FilterStripV2['"]\)/.test(src), false);
    assert.match(src, /import\s+FoodFilterStripV2\s+from\s+['"]\.\/FoodFilterStripV2['"]/);
    assert.match(src, /import\s+TravelFilterStripV2\s+from\s+['"]\.\/TravelFilterStripV2['"]/);
    assert.match(src, /import\s+AlertsFilterStripV2\s+from\s+['"]\.\/AlertsFilterStripV2['"]/);
  });
});
