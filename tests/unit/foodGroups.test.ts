import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FOOD_CATEGORIES } from '../../src/features/food';
import {
  FOOD_GROUPS,
  PRIMARY_FOOD_GROUPS,
  categoryToFoodGroup,
  countMoreFilterSelections,
  groupsToCategories,
  isGroupPartiallySelected,
  isGroupSelected,
  resolveFoodStatusSlot,
  toggleFoodGroupCategories,
} from '../../src/lib/foodGroups';
import { FOOD_LAYER_IDS, buildFoodLayers } from '../../src/components/map/layers/food';

describe('Food group mapping and filter translation (Chunk 10)', () => {
  it('covers every one of the 9 backend FOOD_CATEGORIES without duplicates', () => {
    const allGrouped = FOOD_GROUPS.flatMap((g) => g.categories);
    assert.equal(allGrouped.length, FOOD_CATEGORIES.length);
    assert.deepEqual(new Set(allGrouped), new Set(FOOD_CATEGORIES));

    for (const cat of FOOD_CATEGORIES) {
      const groupId = categoryToFoodGroup(cat);
      assert.ok(groupId);
    }
  });

  it('moves <3% groups (street_tea, other) under More and translates groups to backend categories', () => {
    assert.deepEqual(
      PRIMARY_FOOD_GROUPS.map((g) => g.id),
      ['restaurants', 'sweets', 'cafe_fast']
    );
    assert.deepEqual(groupsToCategories(['restaurants']), [
      'restaurant',
      'food_court',
    ]);
    assert.deepEqual(groupsToCategories(['street_tea', 'sweets']), [
      'street_food',
      'tea_stall',
      'sweets_bakery',
      'dessert',
    ]);
  });

  it('toggles groups with OR semantics and keeps More count synced with partial & extra selections', () => {
    let cats = toggleFoodGroupCategories('restaurants', []);
    assert.deepEqual(cats, ['restaurant', 'food_court']);
    assert.equal(isGroupSelected('restaurants', cats), true);
    assert.equal(countMoreFilterSelections(cats), 0);

    // Adding sweets keeps restaurants (OR)
    cats = toggleFoodGroupCategories('sweets', cats);
    assert.equal(isGroupSelected('restaurants', cats), true);
    assert.equal(isGroupSelected('sweets', cats), true);

    // Partial selection inside restaurants is detected and counted under More
    const partial = cats.filter((c) => c !== 'food_court');
    assert.equal(isGroupSelected('restaurants', partial), false);
    assert.equal(isGroupPartiallySelected('restaurants', partial), true);
    assert.equal(countMoreFilterSelections(partial), 1);

    // Non-primary group street_tea counts under More
    const withStreet = toggleFoodGroupCategories('street_tea', []);
    assert.equal(isGroupSelected('street_tea', withStreet), true);
    assert.equal(countMoreFilterSelections(withStreet), 2);

    // Toggling an already-selected group clears its categories
    assert.deepEqual(toggleFoodGroupCategories('street_tea', withStreet), []);
  });

  it('resolves strictly one status message in priority order: error > stale > truncated > empty', () => {
    assert.equal(
      resolveFoodStatusSlot({
        loading: false,
        totalCount: 0,
        truncated: true,
        staleCode: 'UPSTREAM_UNAVAILABLE',
        error: { code: 'UPSTREAM_UNAVAILABLE', message: 'err' },
      }),
      'error'
    );
    assert.equal(
      resolveFoodStatusSlot({
        loading: false,
        totalCount: 0,
        truncated: true,
        staleCode: 'UPSTREAM_UNAVAILABLE',
        error: null,
      }),
      'stale'
    );
    assert.equal(
      resolveFoodStatusSlot({
        loading: false,
        totalCount: 500,
        truncated: true,
        staleCode: null,
        error: null,
      }),
      'truncated'
    );
    assert.equal(
      resolveFoodStatusSlot({
        loading: false,
        totalCount: 0,
        truncated: false,
        staleCode: null,
        error: null,
      }),
      'empty'
    );
    assert.equal(
      resolveFoodStatusSlot({
        loading: true,
        totalCount: 0,
        truncated: false,
        staleCode: null,
        error: null,
      }),
      null
    );
    assert.equal(
      resolveFoodStatusSlot({
        loading: false,
        totalCount: 42,
        truncated: false,
        staleCode: null,
        error: null,
      }),
      null
    );
  });
});

describe('Direction 3 food layers', () => {
  it('emits 11 Direction 3 layers matching FOOD_LAYER_IDS without legacy circle or video ring', () => {
    const layers = buildFoodLayers({
      theme: 'light',
      language: 'en',
      lens: 'food',
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    });

    assert.deepEqual(
      layers.map((l) => l.id),
      [...FOOD_LAYER_IDS]
    );
    assert.equal(layers.length, 11);
    assert.equal(layers.some((l) => l.id === 'food-pois-circle'), false);
    assert.equal(layers.some((l) => l.id === 'food-pois-video-ring'), false);
    assert.equal(layers.some((l) => l.id === 'food-pois-glyph'), false);

    const clusters = layers.find((l) => l.id === 'food-clusters') as {
      paint?: Record<string, unknown>;
    };
    assert.equal(clusters?.paint?.['circle-color'], '#f8fafc');
    assert.equal(clusters?.paint?.['circle-stroke-color'], '#1e293b');

    const pin = layers.find((l) => l.id === 'food-pois-pin') as {
      layout?: Record<string, unknown>;
    };
    assert.equal(pin?.layout?.['icon-anchor'], 'bottom');
    assert.ok(layers.some((l) => l.id === 'food-pois-video-badge'));
    assert.ok(layers.some((l) => l.id === 'food-pois-selected-halo'));
    assert.ok(layers.some((l) => l.id === 'food-pois-group-selected-halo'));
    assert.ok(layers.some((l) => l.id === 'food-pois-street-stack'));
    assert.ok(layers.some((l) => l.id === 'food-pois-mini-orbit-center'));
  });
});
