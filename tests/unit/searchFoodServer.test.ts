import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FoodPinFeature, FoodSearchItem } from '../../src/features/food';
import { buildSearchGroups, FOOD_SEARCH_MAX_RESULTS } from '../../src/lib/searchIndex';
import { addRecentSearch, readRecentSearches } from '../../src/lib/recentSearches';

const pin = (id: string, name_en: string) =>
  ({
    type: 'Feature',
    id,
    geometry: { type: 'Point', coordinates: [90.4, 23.8] },
    properties: { id, name_en, name_bn: null },
  }) as unknown as FoodPinFeature;

const item = (id: string, name_en: string) =>
  ({ id, name_en, name_bn: null, coordinates: [91.8, 22.3] }) as unknown as FoodSearchItem;

const food = (foodPins: FoodPinFeature[], foodApiItems: FoodSearchItem[], query = 'kacchi') =>
  buildSearchGroups({ query, lens: 'food', language: 'en', foodPins, foodApiItems, news: [] }).find(
    (g) => g.type === 'food'
  )?.results ?? [];

describe('server food search in the map search (AUD-020)', () => {
  it('shows server results when no loaded pin matches, as for a Banglish area name', () => {
    const results = food([], [item('r1', 'Star Kabab')], 'dhanmondi');
    assert.deepEqual(
      results.map((r) => [r.id, r.primary]),
      [['r1', 'Star Kabab']]
    );
    assert.deepEqual((results[0] as { coords: unknown }).coords, [91.8, 22.3]);
  });

  it('puts loaded pins first and never lists a place twice', () => {
    const results = food(
      [pin('a', 'Kacchi Bhai')],
      [item('z', 'Kacchi Dine'), item('a', 'Kacchi Bhai')]
    );
    assert.deepEqual(
      results.map((r) => r.id),
      ['a', 'z']
    );
  });

  it(`lists at most ${FOOD_SEARCH_MAX_RESULTS}, keeping the server's order`, () => {
    const results = food(
      [],
      ['f', 'e', 'd', 'c', 'b', 'a'].map((id) => item(id, `Kacchi ${id}`))
    );
    assert.equal(FOOD_SEARCH_MAX_RESULTS, 5);
    assert.deepEqual(
      results.map((r) => r.id),
      ['f', 'e', 'd', 'c', 'b']
    );
  });

  it('returns no remote food results for empty or whitespace queries', () => {
    assert.deepEqual(food([pin('a', 'Kacchi Bhai')], [item('r1', 'Star Kabab')], '   '), []);
    assert.deepEqual(food([pin('a', 'Kacchi Bhai')], [item('r1', 'Star Kabab')], ''), []);
  });
});

describe('recent searches', () => {
  const storage = () => {
    const values = new Map<string, string>();
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    };
  };

  it('keeps the last three, newest first, without repeats', () => {
    const store = storage();
    for (const query of ['sylhet', 'kacchi', '  ', 'sajek', 'Sylhet', 'cumilla']) {
      addRecentSearch(query, store);
    }
    assert.deepEqual(readRecentSearches(store), ['cumilla', 'Sylhet', 'sajek']);
  });

  it('works without storage and with a broken stored value', () => {
    const blocked = {
      getItem: (): string | null => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    assert.doesNotThrow(() => addRecentSearch('sylhet', blocked));
    assert.deepEqual(readRecentSearches(blocked), []);
    assert.deepEqual(readRecentSearches({ getItem: () => '{', setItem: () => {} }), []);
    assert.deepEqual(readRecentSearches(null), []);
  });
});
