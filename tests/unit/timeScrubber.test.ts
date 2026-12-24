import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('Compact desktop time bars and mobile right-edge vertical scrubber', () => {
  it('removes SSE live dot, pin count, and time.live from NewsTimeBar and sets max-w-[460px]', () => {
    const newsSrc = read('../../src/components/map/NewsTimeBar.tsx');
    assert.equal(newsSrc.includes('sseConnected'), false);
    assert.equal(newsSrc.includes('totalPins'), false);
    assert.equal(newsSrc.includes('time.live'), false);
    assert.equal(newsSrc.includes('maxWidthClass="max-w-[460px]"'), true);
    assert.equal(newsSrc.includes('selectedTravelPinId !== null'), true);
    assert.equal(newsSrc.includes('isMobile={isMobile}'), true);
    assert.equal(newsSrc.includes('mobileBadgeLabel='), true);
    assert.equal(newsSrc.includes('export function isSelectableNewsDate'), true);
  });

  it('removes redundant metric prefix labels from WeatherTimeBar and sets max-w-[320px]', () => {
    const weatherSrc = read('../../src/components/map/WeatherTimeBar.tsx');
    assert.equal(weatherSrc.includes('weather.metric.rain'), false);
    assert.equal(weatherSrc.includes('weather.metric.temp'), false);
    assert.equal(weatherSrc.includes('maxWidthClass="max-w-[320px]"'), true);
    assert.equal(weatherSrc.includes('selectedTravelPinId !== null'), true);
    assert.equal(weatherSrc.includes('isMobile={isMobile}'), true);
  });

  it('adds single-layout mobile right-edge collapsible vertical rail to BstTimeBar with 44px targets, testids, errorText, and drawer hiding', () => {
    const barSrc = read('../../src/components/map/BstTimeBar.tsx');
    assert.equal(barSrc.includes('data-testid="time-scrubber-mobile-toggle"'), true);
    assert.equal(barSrc.includes('data-testid="time-scrubber-mobile-rail"'), true);
    assert.equal(barSrc.includes('min-w-11'), true);
    assert.equal(barSrc.includes('min-h-11') || barSrc.includes('h-11'), true);
    assert.equal(barSrc.includes('anyRightDrawerOpen'), true);
    assert.equal(barSrc.includes('hud-range-vertical'), true);
    assert.equal(barSrc.includes('const showMobileLayout = isMobile && mobileCollapsible;'), true);
    assert.equal(barSrc.includes('aria-label={resetLabel}'), true);
    assert.equal(barSrc.includes('mobileBadgeLabel'), true);
    // Single-layout branch ensures testids and errorText exist in the active mobile rail without duplicate DOM nodes
    const mobileBranch = barSrc.slice(barSrc.indexOf('if (showMobileLayout)'));
    assert.ok(mobileBranch.length > 0 && barSrc.includes('if (showMobileLayout)'));
    assert.equal(mobileBranch.includes('data-testid={resetTestId}'), true);
    assert.equal(mobileBranch.includes('data-testid={sliderTestId}'), true);
    assert.equal(mobileBranch.includes('data-testid={readoutTestId}'), true);
    assert.equal(mobileBranch.includes('errorText'), true);
  });

  it('defines .hud-range-vertical with separate WebKit/Firefox pseudo-elements and focus-visible outlines', () => {
    const css = read('../../src/app/globals.css');
    const blockStart = css.indexOf('.hud-range-vertical');
    assert.ok(blockStart >= 0, 'globals.css must define .hud-range-vertical');
    const slice = css.slice(blockStart, blockStart + 2600);

    assert.match(slice, /writing-mode:\s*vertical-lr/);
    assert.match(slice, /direction:\s*rtl/);
    assert.match(slice, /::-webkit-slider-runnable-track/);
    assert.match(slice, /::-moz-range-track/);
    assert.match(slice, /::-webkit-slider-thumb/);
    assert.match(slice, /::-moz-range-thumb/);
    assert.match(slice, /:focus-visible::-webkit-slider-thumb/);
    assert.match(slice, /:focus-visible::-moz-range-thumb/);
    // Never comma-combine WebKit and Firefox vendor pseudo-elements
    assert.equal(
      /::-webkit-slider-[a-z-]+,\s*[^\{]*::-moz-range-/.test(slice),
      false
    );
    assert.equal(
      /::-moz-range-[a-z-]+,\s*[^\{]*::-webkit-slider-/.test(slice),
      false
    );
  });

  it('keeps desktop time bar stationary when Map Key expands/folds and pauses mobile tour when scrubber opens', () => {
    const hudSrc = read('../../src/components/hud/MapHudV2.tsx');
    const tourSrc = read('../../src/components/onboarding/OraSpotlightTour.tsx');

    // Time bar wrapper left offset must not depend on effectiveMapKeyOpen / leftRailLeftPx
    const timeBarStart = hudSrc.indexOf('ref={timeBarRef}');
    assert.ok(timeBarStart >= 0, 'MapHudV2 must render timeBarRef wrapper');
    const timeBarSlice = hudSrc.slice(timeBarStart, timeBarStart + 900);
    assert.equal(timeBarSlice.includes('effectiveMapKeyOpen'), false);
    assert.equal(timeBarSlice.includes('leftRailLeftPx'), false);
    assert.equal(
      timeBarSlice.includes('isDesktopWide && !effectiveDrawerOpen && !showBottomEventStepper'),
      true
    );

    // MapHudV2 tracks mobileScrubberOpen and pauses OraSpotlightTour while expanded
    assert.equal(hudSrc.includes('mobileScrubberOpen'), true);
    assert.equal(hudSrc.includes('onMobileOpenChange={setMobileScrubberOpen}'), true);
    assert.equal(hudSrc.includes('isMobileScrubberActive'), true);

    // OraSpotlightTour avoids overlapping time-scrubber-mobile-toggle on phones and re-syncs on lens/weather changes
    assert.equal(
      tourSrc.includes('[data-testid="time-scrubber-mobile-toggle"]'),
      true
    );
    assert.equal(tourSrc.includes('overlays.weather'), true);
  });
});
