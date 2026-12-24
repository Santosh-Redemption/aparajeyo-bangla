import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAlertsOverlayDeepLink,
  buildNewsOverlayDeepLink,
  buildV2PlaceShareUrl,
  buildWeatherOverlayDeepLink,
  encodeFoodFiltersForUrl,
  parseV2UrlState,
  serializeV2UrlSearch,
} from '../../src/lib/mapUrlState';

describe('Map UI v2 URL state codec (Chunk 14 / SPEC §2.9)', () => {
  it('parses full SPEC §2.9 deep-link query string cleanly', () => {
    const parsed = parseV2UrlState(
      '?lens=food&g=street_tea,sweets&v=1&fd=sylhet&place=8812&ll=24.89,91.87&z=13'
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
      '?utm_source=share&theme=dark&lang=bn',
      { lat: 23.81034, lng: 90.41256, zoom: 12.345 }
    );

    const out = new URLSearchParams(search);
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
      ''
    );
    assert.equal(districtSearch, '?d=khulna&s=alerts');

    const shareUrl = buildV2PlaceShareUrl({
      placeId: 'place-uuid-1',
      origin: 'https://aparajeyo.example',
      currentSearch: '?g=sweets&ll=24.89,91.87',
    });
    assert.equal(
      shareUrl,
      'https://aparajeyo.example/?lens=food&place=place-uuid-1'
    );
  });

  it('parses and serializes Contract §3 News & Official Alerts deep links without breaking Food ?pin=', () => {
    // 1. News localized deep link
    const newsParsed = parseV2UrlState(
      '?overlay=news&date=2026-12-08&time=14:30&district=BD3026&pin=cluster-uuid-1'
    );
    assert.equal(newsParsed.lens, 'news');
    assert.equal(newsParsed.newsDate, '2026-12-08');
    assert.equal(newsParsed.newsScrubberMinute, 14 * 60 + 30);
    assert.equal(newsParsed.selectedNewsPinId, 'cluster-uuid-1');
    assert.deepEqual(newsParsed.selection, { kind: 'story', id: 'cluster-uuid-1' });
    assert.equal(newsParsed.selectedDistrictCode, 'dhaka');
    assert.equal(newsParsed.selectedDistrictPcode, 'BD3026');
    assert.equal(newsParsed.selectedFoodPinId, null);

    // 2. News National deep link (no district or pin)
    const nationalNews = parseV2UrlState('?overlay=news&date=2026-12-08&time=08:05');
    assert.equal(nationalNews.lens, 'news');
    assert.equal(nationalNews.newsDate, '2026-12-08');
    assert.equal(nationalNews.newsScrubberMinute, 8 * 60 + 5);
    assert.equal(nationalNews.selectedNewsPinId, null);
    assert.equal(nationalNews.selection, null);

    // 3. Official Alerts deep link with district
    const alertsDistrict = parseV2UrlState('?overlay=alerts&district=BD2022');
    assert.equal(alertsDistrict.lens, 'map');
    assert.equal(alertsDistrict.alertsOn, true);
    assert.equal(alertsDistrict.panelOpen, true);
    assert.equal(alertsDistrict.panelSection, 'alerts');
    assert.equal(alertsDistrict.selectedDistrictPcode, 'BD2022');
    assert.equal(alertsDistrict.selectedFoodPinId, null);

    // 4. Official Alerts National deep link (no district) & ?overlay=alerts&pin= never routes to Food
    const alertsNational = parseV2UrlState('?overlay=alerts');
    assert.equal(alertsNational.alertsOn, true);
    assert.equal(alertsNational.panelOpen, false);
    assert.equal(alertsNational.selectedFoodPinId, null);

    const alertsWithPin = parseV2UrlState('?overlay=alerts&pin=alert-uuid-9');
    assert.equal(alertsWithPin.lens, 'map');
    assert.equal(alertsWithPin.alertsOn, true);
    assert.equal(alertsWithPin.selectedFoodPinId, null);
    assert.equal(alertsWithPin.selectedAlertId, 'alert-uuid-9');

    // 5. Food ?pin=... still routes to food lens
    const foodPin = parseV2UrlState('?pin=food-poi-77');
    assert.equal(foodPin.lens, 'food');
    assert.equal(foodPin.selectedFoodPinId, 'food-poi-77');
    assert.deepEqual(foodPin.selection, { kind: 'place', id: 'food-poi-77' });

    // 6. Contract §3 serializers
    assert.equal(
      buildNewsOverlayDeepLink({
        pinId: 'cluster-uuid-1',
        date: '2026-12-08',
        timeMinute: 14 * 60 + 30,
        districtPcode: 'BD3026',
      }),
      '/?overlay=news&date=2026-12-08&time=14%3A30&district=BD3026&pin=cluster-uuid-1'
    );
    assert.equal(
      buildAlertsOverlayDeepLink({ districtPcode: 'BD2022' }),
      '/?overlay=alerts&district=BD2022'
    );
    assert.equal(buildAlertsOverlayDeepLink(), '/?overlay=alerts');

    // 7. v2 serializer handles optional News date/time/story & selectedAlertId
    const newsV2Search = serializeV2UrlSearch(
      {
        lens: 'news',
        selection: { kind: 'story', id: 'cluster-uuid-1' },
        panel: { open: false, section: 'news' },
        selectedDistrictCode: 'dhaka',
        selectedNewsPinId: 'cluster-uuid-1',
        newsDate: '2026-12-08',
        newsScrubberMinute: 870,
        foodCategories: [],
        foodHasVideoOnly: false,
        foodDistrictPcode: null,
      },
      ''
    );
    assert.equal(newsV2Search, '?lens=news&story=cluster-uuid-1&d=dhaka&date=2026-12-08&time=14%3A30');

    const alertV2Search = serializeV2UrlSearch(
      {
        lens: 'map',
        selection: null,
        panel: { open: false, section: 'overview' },
        selectedDistrictCode: null,
        selectedAlertId: 'alert-uuid-9',
        foodCategories: [],
        foodHasVideoOnly: false,
        foodDistrictPcode: null,
      },
      ''
    );
    assert.equal(alertV2Search, '?alert=alert-uuid-9');
  });

  it('parses and serializes Phase 3 Weather overlay deep links (metric=rain|temp|comfort, district, hour)', () => {
    const rainLink = parseV2UrlState(
      '?overlay=weather&metric=rain&district=BD3026&hour=14'
    );
    assert.equal(rainLink.lens, 'map');
    assert.equal(rainLink.weatherOn, true);
    assert.equal(rainLink.weatherMetric, 'rain');
    assert.equal(rainLink.weatherHour, 14);
    assert.equal(rainLink.panelOpen, true);
    assert.equal(rainLink.panelSection, 'weather');
    assert.equal(rainLink.selectedDistrictCode, 'dhaka');
    assert.equal(rainLink.selectedDistrictPcode, 'BD3026');
    assert.equal(rainLink.selectedFoodPinId, null);

    // Supports both metric=temp and metric=comfort alias
    const tempLink = parseV2UrlState('?overlay=weather&metric=temp&hour=09');
    assert.equal(tempLink.weatherOn, true);
    assert.equal(tempLink.weatherMetric, 'temp');
    assert.equal(tempLink.weatherHour, 9);
    assert.equal(tempLink.panelOpen, false);

    const comfortAlias = parseV2UrlState('?overlay=weather&metric=comfort');
    assert.equal(comfortAlias.weatherOn, true);
    assert.equal(comfortAlias.weatherMetric, 'temp');
    assert.equal(comfortAlias.weatherHour, null);

    // Invalid metric/hour fall back safely to rain + null (current BST hour)
    const fallbackWeather = parseV2UrlState('?overlay=weather&metric=wind&hour=29');
    assert.equal(fallbackWeather.weatherOn, true);
    assert.equal(fallbackWeather.weatherMetric, 'rain');
    assert.equal(fallbackWeather.weatherHour, null);

    assert.equal(
      buildWeatherOverlayDeepLink({
        metric: 'temp',
        districtPcode: 'BD3026',
        hour: 9,
      }),
      '/?overlay=weather&metric=temp&district=BD3026&hour=09'
    );

    const serialized = serializeV2UrlSearch(
      {
        lens: 'map',
        weatherOn: true,
        weatherMetric: 'temp',
        weatherHour: 9,
        selection: { kind: 'district', slug: 'dhaka' },
        panel: { open: true, section: 'weather' },
        selectedDistrictCode: 'dhaka',
        foodCategories: [],
        foodHasVideoOnly: false,
        foodDistrictPcode: null,
      },
      ''
    );
    assert.equal(serialized, '?overlay=weather&metric=temp&district=BD3026&hour=09');
  });

  it('parses and serializes Travel v0.1 deep links (getTravelDeepLink ?overlay=travel&district=&pin= and v2 ?lens=travel&tplace=)', () => {
    const handoffPin = parseV2UrlState(
      '?overlay=travel&district=BD2022&pin=11111111-1111-4111-8111-111111111111'
    );
    assert.equal(handoffPin.lens, 'travel');
    assert.equal(handoffPin.selectedTravelPinId, '11111111-1111-4111-8111-111111111111');
    assert.equal(handoffPin.selectedFoodPinId, null);
    assert.deepEqual(handoffPin.selection, {
      kind: 'travel_place',
      id: '11111111-1111-4111-8111-111111111111',
    });
    assert.equal(handoffPin.panelOpen, true);
    assert.equal(handoffPin.panelSection, 'travel');
    assert.equal(handoffPin.travelDistrictPcode, 'BD2022');
    assert.equal(handoffPin.travelShowNewsAlerts, true);

    const serialized = serializeV2UrlSearch(
      {
        lens: 'travel',
        selection: {
          kind: 'travel_place',
          id: '11111111-1111-4111-8111-111111111111',
        },
        panel: { open: true, section: 'travel' },
        selectedDistrictCode: null,
        foodCategories: [],
        foodHasVideoOnly: false,
        foodDistrictPcode: null,
        travelCategories: ['beach_coast', 'island'],
        travelSeasons: ['winter'],
        travelHasVideoOnly: true,
        travelShowNewsAlerts: false,
        travelDistrictPcode: 'BD2022',
        travelSort: 'most_popular',
      },
      ''
    );

    const reparsed = parseV2UrlState(serialized);
    assert.equal(reparsed.lens, 'travel');
    assert.equal(reparsed.selectedTravelPinId, '11111111-1111-4111-8111-111111111111');
    assert.deepEqual(reparsed.travelCategories, ['beach_coast', 'island']);
    assert.deepEqual(reparsed.travelSeasons, ['winter']);
    assert.equal(reparsed.travelHasVideoOnly, true);
    assert.equal(reparsed.travelShowNewsAlerts, false);
    assert.equal(reparsed.travelDistrictPcode, 'BD2022');
    assert.equal(reparsed.travelSort, 'most_popular');
  });

  it('preserves lens=travel when parsing a co-rendered travel alert story URL (?lens=travel&story=...)', () => {
    const parsed = parseV2UrlState('?lens=travel&story=s1');
    assert.equal(parsed.lens, 'travel');
    assert.equal(parsed.selectedNewsPinId, 's1');
    assert.equal(parsed.weatherOn, false);
  });

  it('emits overlay=alerts alongside d= and s= when alertsOn is true and a district panel is open', () => {
    const search = serializeV2UrlSearch(
      {
        alertsOn: true,
        lens: 'map',
        selection: { kind: 'district', slug: 'manikganj' },
        panel: { open: true, section: 'alerts' },
        selectedDistrictCode: 'manikganj',
        foodCategories: [],
        foodHasVideoOnly: false,
        foodDistrictPcode: null,
      },
      ''
    );
    assert.equal(search, '?overlay=alerts&d=manikganj&s=alerts');
    const reparsed = parseV2UrlState(search);
    assert.equal(reparsed.alertsOn, true);
  });

  it('round-trips foodSort via ?sort= without dropping food filters or unmanaged keys', () => {
    const search = serializeV2UrlSearch(
      {
        lens: 'food',
        selection: null,
        panel: { open: false, section: 'food' },
        selectedDistrictCode: null,
        foodCategories: ['tea_stall'],
        foodHasVideoOnly: true,
        foodDistrictPcode: null,
        foodSort: 'top_rated',
      },
      '?alertsStatus=live&utm_source=x'
    );
    const out = new URLSearchParams(search);
    assert.equal(out.get('sort'), 'top_rated');
    assert.equal(out.get('c'), 'tea_stall');
    assert.equal(out.get('v'), '1');
    assert.equal(out.get('alertsStatus'), 'live');
    assert.equal(out.get('utm_source'), 'x');

    const reparsed = parseV2UrlState(search);
    assert.equal(reparsed.foodSort, 'top_rated');
    assert.deepEqual(reparsed.foodCategories, ['tea_stall']);
    assert.equal(reparsed.foodHasVideoOnly, true);

    const defaultSearch = serializeV2UrlSearch(
      {
        lens: 'food',
        selection: null,
        panel: { open: false, section: 'food' },
        selectedDistrictCode: null,
        foodCategories: ['tea_stall'],
        foodHasVideoOnly: true,
        foodDistrictPcode: null,
        foodSort: 'default',
      },
      search
    );
    assert.equal(new URLSearchParams(defaultSearch).has('sort'), false);
  });

  it('clears weatherOn when parsing ?alert=<id> or ?overlay=alerts', () => {
    const byAlert = parseV2UrlState('?alert=a1');
    assert.equal(byAlert.weatherOn, false);
    assert.equal(byAlert.alertsOn, true);

    const byOverlay = parseV2UrlState('?overlay=alerts&district=BD3026');
    assert.equal(byOverlay.weatherOn, false);
    assert.equal(byOverlay.alertsOn, true);
  });

  it('suppresses alertId and alertsOn when alertsStatus option is hidden', () => {
    const parsed = parseV2UrlState('?alert=a1&overlay=alerts', {
      alertsStatus: 'hidden',
    });
    assert.equal(parsed.selectedAlertId, null);
    assert.equal(parsed.alertsOn, false);

    const byDistrictOverlay = parseV2UrlState('?overlay=alerts&d=manikganj', {
      alertsStatus: 'hidden',
    });
    assert.equal(byDistrictOverlay.alertsOn, false);
    assert.equal(byDistrictOverlay.panelSection, 'overview');

    const byDistrictPriority = parseV2UrlState('?view=priority&d=manikganj', {
      alertsStatus: 'hidden',
    });
    assert.equal(byDistrictPriority.alertsOn, false);
    assert.equal(byDistrictPriority.panelSection, 'overview');

    const byLegacyDistrict = parseV2UrlState('?district=BD3026', {
      alertsStatus: 'hidden',
    });
    assert.equal(byLegacyDistrict.panelSection, 'overview');

    const byLegacyDistrictAlerts = parseV2UrlState('?overlay=alerts&district=BD3026', {
      alertsStatus: 'hidden',
    });
    assert.equal(byLegacyDistrictAlerts.alertsOn, false);
    assert.equal(byLegacyDistrictAlerts.panelSection, 'overview');
  });
});
