import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  bstDateMinuteToEpoch,
  type NewsDaySliceFeatureCollection,
  type NewsPinDetail,
} from '../../src/features/news';
import { computeNewsDayCounts } from '../../src/components/map/NewsTimeBar';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

function makeLocalFeature(
  id: string,
  category: string,
  epoch: number,
  precision = 'Exact'
): NewsDaySliceFeatureCollection['features'][number] {
  return {
    type: 'Feature',
    id,
    geometry: { type: 'Point', coordinates: [90.41, 23.81] },
    properties: {
      pin_type: 'news',
      cluster_id: id,
      title_en: id,
      title_bn: id,
      category: category as NewsDaySliceFeatureCollection['features'][number]['properties']['category'],
      location_precision: precision as NewsDaySliceFeatureCollection['features'][number]['properties']['location_precision'],
      corroboration_index: 50,
      source_count: 1,
      event_time: '2026-12-25T10:00:00+06:00',
      event_time_epoch: epoch,
      is_travel_alert: false,
      district_id: 'BD3026',
    },
  } as unknown as NewsDaySliceFeatureCollection['features'][number];
}

function makeNationalItem(
  id: string,
  category: string,
  epoch: number
): NewsPinDetail {
  return {
    id,
    category,
    event_time_epoch: epoch,
  } as unknown as NewsPinDetail;
}

describe('News & Weather desktop live bars and mobile Option A horizontal scrubber', () => {
  it('computes news day counts accurately without double-counting National items', () => {
    const date = '2026-12-25';
    const e0900 = bstDateMinuteToEpoch(date, 9 * 60);
    const e1300 = bstDateMinuteToEpoch(date, 13 * 60);
    const e1400 = bstDateMinuteToEpoch(date, 14 * 60);
    const e1600 = bstDateMinuteToEpoch(date, 16 * 60);

    const newsDaySlice: NewsDaySliceFeatureCollection = {
      type: 'FeatureCollection',
      metadata: {
        overlay: 'news',
        date,
        timezone: 'Asia/Dhaka',
        total_count: 5,
      } as unknown as NewsDaySliceFeatureCollection['metadata'],
      features: [
        makeLocalFeature('l1', 'politics', e0900),
        makeLocalFeature('l2', 'economy', e1300),
        makeLocalFeature('l3', 'politics', e1400),
        makeLocalFeature('l4', 'politics', e1600),
        // Should be excluded so it is never double-counted with newsNationalClusters
        makeLocalFeature('dup-nat', 'politics', e1400, 'National'),
      ],
    };

    const newsNationalClusters: NewsPinDetail[] = [
      makeNationalItem('n1', 'politics', e1300),
      makeNationalItem('n2', 'sports', e0900),
    ];

    const unfiltered = computeNewsDayCounts({
      newsDaySlice,
      newsNationalClusters,
      newsDate: date,
      newsScrubberMinute: null,
      newsCategories: [],
    });
    assert.deepEqual(unfiltered, { total: 6, visible: 6, isFiltered: false });

    // Scrub to 14:30 -> cumulative day-to-time window excludes 16:00 (l4), keeps l1, l2, l3, n1, n2
    const scrubbed = computeNewsDayCounts({
      newsDaySlice,
      newsNationalClusters,
      newsDate: date,
      newsScrubberMinute: 14 * 60 + 30,
      newsCategories: [],
    });
    assert.deepEqual(scrubbed, { total: 6, visible: 5, isFiltered: true });

    // Scrub to 14:30 + Politics filter -> (l1, l3, n1)
    const scrubbedAndCat = computeNewsDayCounts({
      newsDaySlice,
      newsNationalClusters,
      newsDate: date,
      newsScrubberMinute: 14 * 60 + 30,
      newsCategories: ['politics'],
    });
    assert.deepEqual(scrubbedAndCat, { total: 6, visible: 3, isFiltered: true });

    // Stale previous-day 22:00 carryover is excluded from canonical day total on unscrubbed view
    const prevCarryover = bstDateMinuteToEpoch('2026-12-24', 22 * 60 + 30);
    const withCarryover = computeNewsDayCounts({
      newsDaySlice: {
        ...newsDaySlice,
        features: [
          ...newsDaySlice.features,
          makeLocalFeature('prev-carry', 'politics', prevCarryover),
        ],
      },
      newsNationalClusters,
      newsDate: date,
      newsScrubberMinute: null,
      newsCategories: [],
    });
    assert.deepEqual(withCarryover, { total: 6, visible: 6, isFiltered: false });

    // Scrubbing to 00:30 includes previous-day 22:30 carryover in both visible and total (matches map pins)
    const earlyCarryoverScrub = computeNewsDayCounts({
      newsDaySlice: {
        ...newsDaySlice,
        features: [
          ...newsDaySlice.features,
          makeLocalFeature('prev-carry', 'politics', prevCarryover),
        ],
      },
      newsNationalClusters,
      newsDate: date,
      newsScrubberMinute: 30,
      newsCategories: [],
    });
    assert.deepEqual(earlyCarryoverScrub, { total: 7, visible: 1, isFiltered: true });
  });

  it('wires LIVE indicator, dynamic story count, and mobile Option A slots into NewsTimeBar', () => {
    const newsSrc = read('../../src/components/map/NewsTimeBar.tsx');
    assert.equal(newsSrc.includes("t('time.live', language)"), true);
    assert.equal(newsSrc.includes('computeNewsDayCounts'), true);
    assert.equal(newsSrc.includes('data-testid="news-day-count"'), true);
    assert.equal(newsSrc.includes('showLiveDot={isToday}'), true);
    assert.equal(newsSrc.includes('liveTone={isLive}'), true);
    assert.equal(newsSrc.includes('maxWidthClass="max-w-[592px]"'), true);
    assert.equal(newsSrc.includes('mobileCollapsedSummary='), true);
    assert.equal(newsSrc.includes('mobileBottomSlot='), true);
    assert.equal(newsSrc.includes('selectedTravelPinId !== null'), true);
    assert.equal(newsSrc.includes('isMobile={isMobile}'), true);
    assert.equal(newsSrc.includes('mobileBadgeLabel='), true);
    assert.equal(newsSrc.includes('!newsStatus.loading && !newsStatus.error'), true);
    assert.equal(newsSrc.includes('mobileCollapsedNotice='), true);
    assert.equal(newsSrc.includes('export function isSelectableNewsDate'), true);
  });

  it('wires matching mobile Option A horizontal bar and live dot into WeatherTimeBar', () => {
    const weatherSrc = read('../../src/components/map/WeatherTimeBar.tsx');
    assert.match(weatherSrc, /const mobileMetricSwitcher = isMobile \? \(/);
    assert.equal(weatherSrc.includes('weather.metric.rain'), true);
    assert.equal(weatherSrc.includes('weather.metric.temp'), true);
    assert.equal(weatherSrc.includes('weather-mobile-key'), false);
    assert.equal(weatherSrc.includes('showLiveDot'), true);
    assert.equal(weatherSrc.includes('liveTone={isNow}'), true);
    assert.equal(weatherSrc.includes('mobileCollapsedSummary='), true);
    assert.equal(weatherSrc.includes('mobileCollapsedNotice='), true);
    assert.equal(weatherSrc.includes('WEATHER_TEMP_SCALE[theme].slice(0, 5)'), false);
    assert.equal(weatherSrc.includes("weather.keyRain"), true);
    assert.equal(weatherSrc.includes("weather.keyTemp"), true);
    assert.equal(weatherSrc.includes('maxWidthClass="max-w-[356px]"'), true);
    assert.equal(weatherSrc.includes('selectedTravelPinId !== null'), true);
    assert.equal(weatherSrc.includes('isMobile={isMobile}'), true);
  });

  it('implements single-layout mobile Option A horizontal pill/card in BstTimeBar with 44px targets and no animate-ping', () => {
    const barSrc = read('../../src/components/map/BstTimeBar.tsx');
    assert.equal(barSrc.includes('data-testid="time-scrubber-mobile-toggle"'), true);
    assert.equal(barSrc.includes('data-testid="time-scrubber-mobile-rail"'), true);
    assert.equal(barSrc.includes('data-testid="time-scrubber-desktop-toggle"'), true);
    assert.equal(barSrc.includes('onDesktopOpenChange'), true);
    assert.equal(barSrc.includes('hud-range-vertical'), false);
    assert.equal(barSrc.includes('animate-ping'), false);
    assert.equal(barSrc.includes('min-w-11'), true);
    assert.equal(barSrc.includes('min-h-11') || barSrc.includes('h-11'), true);
    assert.equal(barSrc.includes('anyRightDrawerOpen'), true);
    assert.equal(barSrc.includes('showLiveDot'), true);
    assert.equal(barSrc.includes('metaSlot'), true);
    assert.equal(barSrc.includes('const showMobileLayout = isMobile && mobileCollapsible;'), true);
    assert.equal(barSrc.includes('aria-label={resetLabel}'), true);
    assert.equal(barSrc.includes('mobileBadgeLabel'), true);
    assert.equal(barSrc.includes('mobileCollapsedNotice'), true);
    assert.equal(barSrc.includes('onMobileOpenChangeRef.current?.(false)'), true);
    assert.equal(barSrc.includes('effectiveMobileOpen'), true);
    const mobileBranch = barSrc.slice(barSrc.indexOf('if (showMobileLayout)'));
    assert.ok(mobileBranch.length > 0 && barSrc.includes('if (showMobileLayout)'));
    assert.equal(barSrc.includes('data-testid={resetTestId}'), true);
    assert.equal(mobileBranch.includes('renderResetPill()'), true);
    assert.equal(mobileBranch.includes('data-testid={sliderTestId}'), true);
    assert.equal(mobileBranch.includes('data-testid={readoutTestId}'), true);
    assert.equal(mobileBranch.includes('errorText'), true);
    assert.equal(mobileBranch.includes('hud-range'), true);
  });

  it('defines .hud-range with separate WebKit/Firefox pseudo-elements and removes .hud-range-vertical', () => {
    const css = read('../../src/app/globals.css');
    assert.equal(css.includes('.hud-range-vertical'), false);
    const blockStart = css.indexOf('.hud-range {');
    assert.ok(blockStart >= 0, 'globals.css must define .hud-range');
    const slice = css.slice(blockStart, blockStart + 2000);

    assert.match(slice, /::-webkit-slider-runnable-track/);
    assert.match(slice, /::-moz-range-track/);
    assert.match(slice, /::-webkit-slider-thumb/);
    assert.match(slice, /::-moz-range-thumb/);
    assert.match(slice, /:focus-visible::-webkit-slider-thumb/);
    assert.match(slice, /:focus-visible::-moz-range-thumb/);
    assert.equal(
      /::-webkit-slider-[a-z-]+,\s*[^\{]*::-moz-range-/.test(slice),
      false
    );
    assert.equal(
      /::-moz-range-[a-z-]+,\s*[^\{]*::-webkit-slider-/.test(slice),
      false
    );
  });

  it('keeps desktop time bar stationary when Map Key expands/folds, hides Ora when mobile card opens, and pauses tour', () => {
    const hudSrc = read('../../src/components/hud/MapHudV2.tsx');
    const tourSrc = read('../../src/components/onboarding/OraSpotlightTour.tsx');

    const timeBarStart = hudSrc.indexOf('ref={timeBarRef}');
    assert.ok(timeBarStart >= 0, 'MapHudV2 must render timeBarRef wrapper');
    const timeBarSlice = hudSrc.slice(timeBarStart, timeBarStart + 900);
    // Only the desktop event stepper shifts for the expanded Map Key; News/Weather bars stay on desktopTimeBarInsetPx
    assert.match(timeBarSlice, /showBottomEventStepper\s*&&\s*showDesktopMapKey\s*&&\s*effectiveMapKeyOpen/);
    assert.equal(timeBarSlice.includes('leftRailLeftPx'), false);
    assert.equal(timeBarSlice.includes('desktopTimeBarInsetPx'), true);
    assert.equal(hudSrc.includes('desktopScrubberOpen'), true);
    assert.equal(hudSrc.includes('onDesktopOpenChange={handleDesktopScrubberOpenChange}'), true);

    assert.equal(hudSrc.includes('mobileScrubberOpen'), true);
    assert.equal(hudSrc.includes('onMobileOpenChange={setMobileScrubberOpen}'), true);
    assert.equal(hudSrc.includes('isMobileScrubberActive'), true);
    assert.match(hudSrc, /setMobileScrubberOpen\(false\)/);
    assert.equal(hudSrc.includes('isRightEdgeMobileScrubber'), false);
    assert.match(hudSrc, /isRankedListOpen\s*\|\|\s*isMobileScrubberActive/);

    assert.equal(
      tourSrc.includes('[data-testid="time-scrubber-mobile-toggle"]'),
      true
    );
    assert.equal(tourSrc.includes('overlays.weather'), true);
  });
});
