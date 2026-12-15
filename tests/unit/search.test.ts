import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FoodPinFeature } from '../../src/features/food';
import type { TravelPinFeature } from '../../src/features/travel';
import type { NewsCluster } from '../../src/types';
import { DISTRICT_CODES } from '../../src/lib/geo/districtCodes';
import {
  SEARCH_MAX_PER_GROUP,
  buildSearchGroups,
  nextActiveIndex,
  normalizeSearchText,
  searchDistricts,
  searchFoodPins,
  searchGroupOrder,
  searchNews,
  searchOptionId,
  searchTravelPins,
} from '../../src/lib/searchIndex';
import { useMapStore } from '../../src/store/useMapStore';

function pin(id: string, nameEn: string | null, nameBn: string | null): FoodPinFeature {
  return {
    type: 'Feature',
    id,
    geometry: { type: 'Point', coordinates: [90.4, 23.8] },
    properties: {
      id,
      pin_type: 'food_poi',
      district_id: 'BD3026',
      upazila_id: null,
      name_en: nameEn,
      name_bn: nameBn,
      category: 'restaurant',
      has_video: false,
      thumbnail_url: null,
      source: 'osm',
    },
  } as unknown as FoodPinFeature;
}

function story(id: string, districtCode: string, headline: string, headlineBn: string): NewsCluster {
  return {
    id,
    districtCode,
    headline,
    headlineBn,
    summary: '',
    summaryBn: '',
    category: 'All',
    outlets: [],
    timestamp: '2026-01-01T00:00:00Z',
    storyCount: 1,
  } as unknown as NewsCluster;
}

describe('Unified search normalisation and district matching (Chunk 13)', () => {
  it('normalises NFC, strips ZWJ/ZWNJ and case-folds Latin', () => {
    assert.equal(normalizeSearchText('  DHAKA  City '), 'dhaka city');
    assert.equal(normalizeSearchText('ঢা\u200Cকা'), normalizeSearchText('ঢাকা'));
    assert.equal(normalizeSearchText('র\u200D্যাব'), normalizeSearchText('র্যাব'));
    // য় precomposed (U+09DF) and decomposed (U+09AF U+09BC) match after NFC
    assert.equal(normalizeSearchText('\u09DF'), normalizeSearchText('\u09AF\u09BC'));
  });

  it('finds Dhaka from "ঢাকা", "dhaka" and "DHAKA" regardless of UI language', () => {
    for (const lang of ['en', 'bn'] as const) {
      for (const q of ['ঢাকা', 'dhaka', 'DHAKA', 'Dha']) {
        const results = searchDistricts(q, lang);
        assert.equal(results[0]?.slug, 'dhaka', `${q} (${lang}) should rank Dhaka first`);
      }
    }
    assert.equal(searchDistricts('ঢাকা', 'bn')[0].primary, 'ঢাকা');
    assert.equal(searchDistricts('ঢাকা', 'bn')[0].secondary, 'Dhaka');
    assert.equal(searchDistricts('dhaka', 'en')[0].primary, 'Dhaka');
  });

  it('reaches every one of the 64 districts by its English and its Bangla name', () => {
    assert.equal(DISTRICT_CODES.length, 64);
    for (const d of DISTRICT_CODES) {
      const byEn = searchDistricts(d.nameEn, 'en').map((r) => r.slug);
      const byBn = searchDistricts(d.nameBn, 'bn').map((r) => r.slug);
      assert.ok(byEn.includes(d.slug), `EN "${d.nameEn}" should find ${d.slug}`);
      assert.ok(byBn.includes(d.slug), `BN "${d.nameBn}" should find ${d.slug}`);
      assert.ok(byEn.length <= SEARCH_MAX_PER_GROUP);
    }
  });
});

describe('Unified search groups, food places and news (Chunk 13)', () => {
  const pins = [
    pin('p1', 'Star Kabab', 'স্টার কাবাব'),
    pin('p2', 'Kabab Factory', null),
    pin('p3', null, 'কাবাব ঘর'),
    pin('p4', 'Kababiana', null),
    pin('p5', 'Kabab Kingdom', null),
    pin('p1', 'Star Kabab', 'স্টার কাবাব'),
  ];

  it('matches loaded food places by either name, dedupes and caps at 4', () => {
    const latin = searchFoodPins(pins, 'kabab', 'en');
    assert.equal(latin.length, SEARCH_MAX_PER_GROUP);
    assert.equal(new Set(latin.map((r) => r.id)).size, latin.length);
    const bangla = searchFoodPins(pins, 'কাবাব', 'bn').map((r) => r.id);
    assert.deepEqual(bangla.sort(), ['p1', 'p3']);
    assert.deepEqual(searchFoodPins(pins, 'star', 'en')[0].coords, [90.4, 23.8]);
  });

  it('matches news headlines in both languages and keeps the story district', () => {
    const stories = [story('n1', 'sylhet', 'Flood warning in Sylhet', 'সিলেটে বন্যা সতর্কতা')];
    assert.equal(searchNews(stories, 'flood', 'en')[0].districtSlug, 'sylhet');
    assert.equal(searchNews(stories, 'বন্যা', 'en')[0].primary, 'Flood warning in Sylhet');
    assert.equal(searchNews(stories, 'বন্যা', 'bn')[0].secondary, 'সিলেট');
  });

  it('orders groups by lens, omits empty or hidden groups and builds stable option ids', () => {
    assert.deepEqual(searchGroupOrder('map'), ['districts', 'food', 'travel', 'news']);
    assert.deepEqual(searchGroupOrder('food'), ['food', 'districts', 'travel', 'news']);
    assert.deepEqual(searchGroupOrder('travel'), ['travel', 'districts', 'food', 'news']);
    assert.deepEqual(searchGroupOrder('news'), ['news', 'districts', 'food', 'travel']);

    const stories = [story('n1', 'dhaka', 'Dhaka traffic update', 'ঢাকার যানজট')];
    const foodPins = [pin('d1', 'Dhaka Biryani', null)];
    const travelPins: TravelPinFeature[] = [
      {
        type: 'Feature',
        id: 't1',
        geometry: { type: 'Point', coordinates: [90.4, 23.7] },
        properties: {
          id: 't1',
          pin_type: 'travel_poi',
          district_id: 'BD3026',
          upazila_id: null,
          name_en: 'Dhaka Lalbagh Fort',
          name_bn: 'লালবাগ কেল্লা',
          category: 'heritage_historical',
          has_video: true,
          thumbnail_url: null,
          source: 'osm',
          view_count: 1200,
          rating: null,
        },
      },
    ];
    assert.equal(searchTravelPins(travelPins, 'কেল্লা', 'bn')[0]?.id, 't1');

    const food = buildSearchGroups({
      query: 'dhaka',
      lens: 'food',
      language: 'en',
      foodPins,
      travelPins,
      news: stories,
    });
    assert.deepEqual(food.map((g) => g.type), ['food', 'districts', 'travel', 'news']);

    const travelFirst = buildSearchGroups({
      query: 'dhaka',
      lens: 'travel',
      language: 'en',
      foodPins,
      travelPins,
      news: stories,
    });
    assert.deepEqual(travelFirst.map((g) => g.type), ['travel', 'districts', 'food', 'news']);

    const hidden = buildSearchGroups({
      query: 'dhaka',
      lens: 'news',
      language: 'en',
      foodPins,
      news: stories,
      includeNews: false,
    });
    assert.deepEqual(hidden.map((g) => g.type), ['districts', 'food']);
    assert.equal(
      buildSearchGroups({ query: 'zzzz', lens: 'map', language: 'en', foodPins, news: stories })
        .length,
      0
    );
    assert.equal(searchOptionId(food[0].results[0]), 'map-search-opt-food-d1');
  });

  it('moves the active option with ArrowUp/Down (wrapping), Home and End', () => {
    assert.equal(nextActiveIndex('ArrowDown', -1, 5), 0);
    assert.equal(nextActiveIndex('ArrowDown', 4, 5), 0);
    assert.equal(nextActiveIndex('ArrowUp', 0, 5), 4);
    assert.equal(nextActiveIndex('ArrowUp', -1, 5), 4);
    assert.equal(nextActiveIndex('Home', 3, 5), 0);
    assert.equal(nextActiveIndex('End', 1, 5), 4);
    assert.equal(nextActiveIndex('ArrowDown', -1, 0), -1);
  });

  it('selectStory from search opens the story district on News, and a lens switch closes it', () => {
    useMapStore.setState({
      lens: 'map',
      overlays: { alerts: false, labels: 'auto' },
      selection: null,
      panel: { open: false, section: 'overview', detent: 'peek' },
      selectedDistrictCode: null,
      selectedDistrictPcode: null,
    });
    useMapStore.getState().selectStory('n1', 'search', 'dhaka');
    const s = useMapStore.getState();
    assert.equal(s.lens, 'news');
    assert.deepEqual(s.selection, { kind: 'story', id: 'n1' });
    assert.equal(s.panel.open, true);
    assert.equal(s.panel.section, 'news');
    assert.equal(s.panel.source, 'search');
    assert.equal(s.selectedDistrictCode, 'dhaka');
    assert.equal(s.selectedDistrictPcode, 'BD3026');

    useMapStore.getState().setLens('food');
    assert.equal(useMapStore.getState().panel.open, false);
  });
});
