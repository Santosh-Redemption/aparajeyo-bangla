import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { districts, getCivicInfo } from '../../src/data/mockData';
import {
  buildDirectionsUrl,
  filterPresentAdminFacts,
  formatCoordinates,
  formatPlaceBreadcrumb,
  hasDismissedFirstRunHint,
  isPresentValue,
  markFirstRunHintDismissed,
  type SimpleStorageLike,
} from '../../src/lib/panelHelpers';
import { buildDistrictBaseLayers } from '../../src/components/map/layers';
import { LIGHT_CANVAS } from '../../src/components/map/layers/lightCanvas';
import {
  buildRankedListResetKey,
  filterRankedListPins,
} from '../../src/components/map/FoodRankedList';
import { classifyFoodPlaceErrorKind } from '../../src/components/drawer/PlacePanelV2';
import { shouldFlyToCoords } from '../../src/components/map/hooks/useFoodPinsSync';

function createMemStorage(): SimpleStorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe('Panel data sanitization and formatting (Chunk 11)', () => {
  it('filters out N/A, empty, and undefined administrative facts across all 64 districts', () => {
    assert.equal(isPresentValue('N/A'), false);
    assert.equal(isPresentValue('undefined'), false);
    assert.equal(isPresentValue('   '), false);
    assert.equal(isPresentValue('1,463 km²'), true);

    for (const d of districts) {
      const civic = getCivicInfo(d.districtCode);
      for (const lang of ['en', 'bn'] as const) {
        const facts = filterPresentAdminFacts(civic.adminInfo, lang);
        for (const fact of facts) {
          assert.ok(fact.label.length > 0);
          assert.ok(fact.value.length > 0);
          assert.notEqual(fact.value.toUpperCase(), 'N/A');
          assert.equal(fact.value.includes('undefined'), false);
        }
      }
    }
  });

  it('formats place breadcrumbs without raw pcodes or undefined', () => {
    assert.equal(
      formatPlaceBreadcrumb(
        {
          upazila_name_en: 'Dhanmondi',
          district_name_en: 'Dhaka',
          district_id: 'BD3026',
        },
        'en'
      ),
      'Dhanmondi · Dhaka'
    );
    assert.equal(
      formatPlaceBreadcrumb(
        {
          upazila_name_en: null,
          district_name_en: null,
          district_id: 'BD3026',
        },
        'bn'
      ),
      'ঢাকা'
    );
    assert.equal(
      formatPlaceBreadcrumb({ upazila_name_en: undefined, district_name_en: undefined }, 'en'),
      ''
    );
  });

  it('builds directions links that iPhones can open (AUD-057) and persists first-run hint dismissal', () => {
    assert.equal(
      buildDirectionsUrl(23.8103, 90.4125),
      'https://www.google.com/maps/dir/?api=1&destination=23.810300,90.412500'
    );
    assert.equal(buildDirectionsUrl(Number.NaN, 90.4125), null);
    assert.equal(formatCoordinates(23.8103, 90.4125), '23.81030, 90.41250');

    const storage = createMemStorage();
    assert.equal(hasDismissedFirstRunHint(storage), false);
    markFirstRunHintDismissed(storage);
    assert.equal(hasDismissedFirstRunHint(storage), true);
  });

  it('adds 0.10 selected-district fill tint and 2.5px selection ring', () => {
    const layers = buildDistrictBaseLayers({
      theme: 'light',
      language: 'en',
      lens: 'map',
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: 'dhaka',
    });

    const fill = layers.find((l) => l.id === 'districts-selected-fill') as {
      paint?: Record<string, unknown>;
    };
    const outline = layers.find((l) => l.id === 'districts-selected-outline') as {
      paint?: Record<string, unknown>;
    };
    assert.equal(fill?.paint?.['fill-opacity'], 0.1);
    assert.equal(fill?.paint?.['fill-color'], LIGHT_CANVAS.text);
    assert.equal(outline?.paint?.['line-width'], 2.5);
    assert.equal(outline?.paint?.['line-color'], LIGHT_CANVAS.text);
  });
});

describe('Ranked list interactions & scoping (LIVE-1, FOOD-2, FOOD-3, FOOD-5/TRAVEL-5, TRAVEL-8)', () => {
  const foodSrc = readFileSync(
    new URL('../../src/components/map/FoodRankedList.tsx', import.meta.url),
    'utf8'
  );
  const travelSrc = readFileSync(
    new URL('../../src/components/map/TravelRankedList.tsx', import.meta.url),
    'utf8'
  );

  it('LIVE-1: FoodRankedList and TravelRankedList enable pointer-events-auto and sit below top bar', () => {
    assert.equal(foodSrc.includes('data-testid="food-ranked-list"'), true);
    assert.equal(travelSrc.includes('data-testid="travel-ranked-list"'), true);

    for (const [name, src] of [
      ['FoodRankedList', foodSrc],
      ['TravelRankedList', travelSrc],
    ] as const) {
      const sectionMatch = src.match(/<section[\s\S]*?>/);
      assert.ok(sectionMatch, `${name} must render a <section>`);
      const sectionTag = sectionMatch[0];
      assert.ok(
        sectionTag.includes('pointer-events-auto'),
        `${name} <section> must include pointer-events-auto`
      );
      assert.ok(sectionTag.includes('z-20'), `${name} <section> must include z-20`);
      assert.equal(
        sectionTag.includes('z-30'),
        false,
        `${name} <section> must not include z-30`
      );
    }
  });

  it('FOOD-2: FoodRankedList does not clobber history state with legacy deep links', () => {
    assert.equal(foodSrc.includes('history.replaceState'), false);
    assert.equal(foodSrc.includes('getFoodDeepLink'), false);
  });

  it('FOOD-3: FoodRankedList header badge reads foodDistrictPcode, not selectedDistrictPcode', () => {
    assert.equal(foodSrc.includes('foodDistrictPcode'), true);
    assert.equal(foodSrc.includes('selectedDistrictPcode'), false);
  });

  it('FOOD-5/TRAVEL-5: filterRankedListPins scopes to bloom memberIds without re-sorting', () => {
    const a = { id: 'a', rank: 1 };
    const b = { id: 'b', rank: 2 };
    const c = { id: 'c', rank: 3 };
    const d = { id: 'd', rank: 4 };
    const pins = [a, b, c, d];

    assert.deepEqual(filterRankedListPins(pins, ['d', 'b']), [b, d]);
    assert.deepEqual(filterRankedListPins(pins, null), [a, b, c, d]);
    assert.deepEqual(filterRankedListPins(pins, []), []);
  });

  it('TRAVEL-8: buildRankedListResetKey changes on sort, district, category, season, video, or scope change', () => {
    const base = {
      sort: 'default',
      districtPcode: null as string | null,
      categories: ['nature_hills'],
      hasVideoOnly: false,
      seasons: ['winter'],
      scopedIds: null as readonly string[] | null,
    };

    const baseKey = buildRankedListResetKey(base);
    assert.equal(baseKey, buildRankedListResetKey({ ...base }));
    assert.notEqual(buildRankedListResetKey({ ...base, sort: 'views' }), baseKey);
    assert.notEqual(
      buildRankedListResetKey({ ...base, districtPcode: 'BD3026' }),
      baseKey
    );
    assert.notEqual(
      buildRankedListResetKey({ ...base, categories: ['coast_water'] }),
      baseKey
    );
    assert.notEqual(
      buildRankedListResetKey({ ...base, seasons: ['monsoon'] }),
      baseKey
    );
    assert.notEqual(buildRankedListResetKey({ ...base, hasVideoOnly: true }), baseKey);
    assert.notEqual(
      buildRankedListResetKey({ ...base, scopedIds: ['a', 'b'] }),
      baseKey
    );
  });
});

describe('Food PlacePanel & fly-to guards (FOOD-1, FOOD-8, FOOD-9)', () => {
  it('FOOD-1: classifyFoodPlaceErrorKind maps FOOD_PLACE_NOT_FOUND, INVALID_ID, and NOT_FOUND to not_found', () => {
    assert.equal(classifyFoodPlaceErrorKind('FOOD_PLACE_NOT_FOUND'), 'not_found');
    assert.equal(classifyFoodPlaceErrorKind('INVALID_ID'), 'not_found');
    assert.equal(classifyFoodPlaceErrorKind('NOT_FOUND'), 'not_found');

    assert.equal(classifyFoodPlaceErrorKind('UPSTREAM_UNAVAILABLE'), 'retryable');
    assert.equal(classifyFoodPlaceErrorKind('INTERNAL_ERROR'), 'retryable');
    assert.equal(classifyFoodPlaceErrorKind('RATE_LIMITED'), 'retryable');
  });

  it('FOOD-8: shouldFlyToCoords skips duplicate coordinates within 1e-6 and flies on distinct pin or new coords', () => {
    const coords = [90.4125, 23.8103] as const;
    // Distinct pin (prev is null) or initial flyTo -> flies
    assert.equal(shouldFlyToCoords(null, coords), true);
    // Duplicate within 1e-6 -> skips
    assert.equal(shouldFlyToCoords(coords, [90.4125, 23.8103]), false);
    assert.equal(shouldFlyToCoords(coords, [90.4125 + 5e-7, 23.8103 - 5e-7]), false);
    // New coords beyond 1e-6 -> flies
    assert.equal(shouldFlyToCoords(coords, [90.4126, 23.8103]), true);
    assert.equal(shouldFlyToCoords(coords, [90.4125, 23.8104]), true);
    // Null next -> never flies
    assert.equal(shouldFlyToCoords(coords, null), false);
    assert.equal(shouldFlyToCoords(null, null), false);
  });

  it('FOOD-9: PlacePanelV2 keys submittedAggregates by requestKey and MapHudV2 keys PlacePanelV2 by selectedFoodPinId', () => {
    const placePanelSrc = readFileSync(
      new URL('../../src/components/drawer/PlacePanelV2.tsx', import.meta.url),
      'utf8'
    );
    const mapHudSrc = readFileSync(
      new URL('../../src/components/hud/MapHudV2.tsx', import.meta.url),
      'utf8'
    );

    assert.equal(placePanelSrc.includes('submittedAggregates?.key === requestKey'), true);
    assert.equal(placePanelSrc.includes('submittedAggregates?.pinId'), false);
    assert.match(mapHudSrc, /<PlacePanelV2\b[\s\S]*?key=\{selectedFoodPinId\}/);

    assert.equal(placePanelSrc.includes('languageRef.current'), true);
    const fetchEffectMatch = placePanelSrc.match(
      /getFoodPinDetail\(selectedFoodPinId\)[\s\S]*?\},\s*\[([^\]]*)\]\);/
    );
    assert.ok(fetchEffectMatch, 'PlacePanelV2 must have getFoodPinDetail useEffect deps');
    assert.equal(
      /\blanguage\b/.test(fetchEffectMatch[1]),
      false,
      'PlacePanelV2 fetch useEffect deps must exclude language'
    );
  });
});
