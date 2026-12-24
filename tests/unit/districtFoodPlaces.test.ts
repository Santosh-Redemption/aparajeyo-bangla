import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import DistrictFoodPlaces from '../../src/components/drawer/DistrictFoodPlaces';
import type { FoodCategory, FoodPinFeature } from '../../src/features/food';
import { getDistrictFoodPlaces, type FoodGroupId } from '../../src/lib/foodGroups';

const pin = (
  id: string,
  category: FoodCategory,
  extra: { rating?: number; has_video?: boolean; view_count?: number } = {}
) =>
  ({
    type: 'Feature',
    id,
    geometry: { type: 'Point', coordinates: [90.4, 23.8] },
    properties: {
      id,
      name_en: `Place ${id}`,
      name_bn: `জায়গা ${id}`,
      category,
      rating: null,
      has_video: false,
      view_count: 0,
      ...extra,
    },
  }) as unknown as FoodPinFeature;

const pins = [
  pin('plain', 'restaurant'),
  pin('seen', 'restaurant', { view_count: 90 }),
  pin('video', 'cafe', { has_video: true }),
  pin('rated', 'sweets_bakery', { rating: 4.5 }),
  pin('top', 'restaurant', { rating: 4.9 }),
];

describe('district food places (AUD-045)', () => {
  it('lists rated places first, then those with a video, then the most viewed', () => {
    assert.deepEqual(
      getDistrictFoodPlaces(pins, null).map((p) => p.properties.id),
      ['top', 'rated', 'video', 'seen', 'plain']
    );
  });

  it('filters by category group and stops at ten', () => {
    assert.deepEqual(
      getDistrictFoodPlaces(pins, 'restaurants').map((p) => p.properties.id),
      ['top', 'seen', 'plain']
    );
    const many = Array.from({ length: 30 }, (_, i) => pin(`p${i}`, 'restaurant'));
    assert.equal(getDistrictFoodPlaces(many, null).length, 10);
  });

  const render = (activeGroupId: FoodGroupId | null, language: 'en' | 'bn' = 'en') =>
    renderToStaticMarkup(
      createElement(DistrictFoodPlaces, {
        pins,
        language,
        activeGroupId,
        onSelectGroup: () => {},
        onOpenPlace: () => {},
      })
    );

  it('shows category buttons, then places as buttons with their rating or video mark', () => {
    const html = render(null);
    assert.equal(html.match(/data-testid="district-food-category"/g)?.length, 3);
    assert.equal(html.match(/data-testid="district-food-place"/g)?.length, 5);
    assert.match(html, /aria-pressed="false"/);
    assert.match(html, /Place top/);
    assert.match(html, /4\.9/);
    assert.match(html, /Video/);
    assert.doesNotMatch(html, /district-food-clear/);
  });

  it('marks the chosen category, offers a way back, and lists only that category', () => {
    const html = render('cafe_fast', 'bn');
    assert.match(html, /aria-pressed="true"/);
    assert.match(html, /data-testid="district-food-clear"/);
    assert.equal(html.match(/data-testid="district-food-place"/g)?.length, 1);
    assert.match(html, /জায়গা video/);
  });
});
