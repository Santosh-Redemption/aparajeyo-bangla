import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countActiveFilters, type LensFilterState } from '../../src/components/hud/lensFilters';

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
