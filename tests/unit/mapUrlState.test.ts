import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildV2PlaceShareUrl,
  encodeFoodFiltersForUrl,
  parseV2UrlState,
  serializeV2UrlSearch,
} from '../../src/lib/mapUrlState';

describe('Map UI v2 URL state codec (Chunk 14 / SPEC §2.9)', () => {
  it('parses full SPEC §2.9 deep-link query string cleanly', () => {
    const parsed = parseV2UrlState(
      '?ui=v2&lens=food&g=street_tea,sweets&v=1&fd=sylhet&place=8812&ll=24.89,91.87&z=13'
    );
    assert.equal(parsed.lens, 'food');
    assert.deepEqual(parsed.selection, { kind: 'place', id: '8812' });
    assert.equal(parsed.panelOpen, true);
    assert.equal(parsed.selectedFoodPinId, '8812');
    assert.equal(parsed.foodHasVideoOnly, true);
    assert.equal(parsed.foodDistrictPcode, 'BD6091');
    assert.deepEqual(parsed.foodCategories, [
      'street_food',
      'tea_stall',
      'sweets_bakery',
      'dessert',
    ]);
    assert.deepEqual(parsed.camera, { center: [91.87, 24.89], zoom: 13 });
  });

  it('ignores invalid params silently and never reads theme/language from URL', () => {
    const parsed = parseV2UrlState(
      '?lens=unknown&d=not_a_district&s=bogus&g=fake&c=nope&v=0&fd=bad&ll=nan,200&z=99&theme=dark&lang=bn'
    );
    assert.equal(parsed.lens, 'map');
    assert.equal(parsed.selection, null);
    assert.equal(parsed.panelOpen, false);
    assert.equal(parsed.panelSection, 'overview');
    assert.deepEqual(parsed.foodCategories, []);
    assert.equal(parsed.foodHasVideoOnly, false);
    assert.equal(parsed.foodDistrictPcode, null);
    assert.equal(parsed.camera, null);
  });

  it('round-trips whole groups (g) and partial extra categories (c)', () => {
    const encoded = encodeFoodFiltersForUrl(['street_food', 'tea_stall', 'food_court']);
    assert.deepEqual(encoded.g, ['street_tea']);
    assert.deepEqual(encoded.c, ['food_court']);

    const search = serializeV2UrlSearch(
      {
        lens: 'food',
        selection: null,
        panel: { open: false, section: 'food' },
        selectedDistrictCode: null,
        foodCategories: ['street_food', 'tea_stall', 'food_court'],
        foodHasVideoOnly: true,
        foodDistrictPcode: 'BD3026',
      },
      '?ui=v2&theme=dark&lang=bn&utm_source=share',
      { lat: 23.81034, lng: 90.41256, zoom: 12.345 }
    );

    const out = new URLSearchParams(search);
    assert.equal(out.get('ui'), 'v2');
    assert.equal(out.get('utm_source'), 'share');
    assert.equal(out.get('lens'), 'food');
    assert.equal(out.get('g'), 'street_tea');
    assert.equal(out.get('c'), 'food_court');
    assert.equal(out.get('v'), '1');
    assert.equal(out.get('fd'), 'dhaka');
    assert.equal(out.get('ll'), '23.8103,90.4126');
    assert.equal(out.get('z'), '12.35');

    const reparsed = parseV2UrlState(search);
    assert.deepEqual(reparsed.foodCategories, ['street_food', 'tea_stall', 'food_court']);
    assert.equal(reparsed.foodDistrictPcode, 'BD3026');
    assert.equal(reparsed.foodHasVideoOnly, true);
  });

  it('serializes district + non-default section, story, and canonical Share URL', () => {
    const districtSearch = serializeV2UrlSearch(
      {
        lens: 'map',
        selection: { kind: 'district', slug: 'khulna' },
        panel: { open: true, section: 'alerts' },
        selectedDistrictCode: 'khulna',
        foodCategories: [],
        foodHasVideoOnly: false,
        foodDistrictPcode: null,
      },
      '?ui=v2'
    );
    assert.equal(districtSearch, '?ui=v2&d=khulna&s=alerts');

    const shareUrl = buildV2PlaceShareUrl({
      placeId: 'place-uuid-1',
      origin: 'https://aparajeyo.example',
      currentSearch: '?ui=v2&g=sweets&ll=24.89,91.87',
    });
    assert.equal(
      shareUrl,
      'https://aparajeyo.example/?ui=v2&lens=food&place=place-uuid-1'
    );
  });
});
