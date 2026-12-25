import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  computeDesktopControlsTopPx,
  computeLeftRailOffsetPx,
  computeMapKeyMaxHeightPx,
  computeRankedListLeftPx,
  hasActiveMapKey,
  shouldLiftMapKeyAboveBottomStack,
} from '../../src/components/hud/mapKeyHelpers';

describe('MapKeyV2 lower-left 1/4 drawer helpers and layout contracts', () => {
  it('returns false on plain map lens when alerts and weather are off', () => {
    assert.equal(
      hasActiveMapKey({
        lens: 'map',
        overlays: { alerts: false, weather: false, labels: 'auto' },
        alertsStatus: 'hidden',
        newsStatus: 'live',
      }),
      false
    );
    assert.equal(
      hasActiveMapKey({
        lens: 'map',
        overlays: { alerts: true, weather: false, labels: 'auto' },
        alertsStatus: 'hidden',
        newsStatus: 'live',
      }),
      false
    );
  });

  it('returns true for news, food, travel, weather, and visible alerts', () => {
    assert.equal(
      hasActiveMapKey({
        lens: 'news',
        overlays: { alerts: false, weather: false, labels: 'auto' },
        alertsStatus: 'hidden',
        newsStatus: 'live',
      }),
      true
    );
    assert.equal(
      hasActiveMapKey({
        lens: 'news',
        overlays: { alerts: false, weather: false, labels: 'auto' },
        alertsStatus: 'hidden',
        newsStatus: 'hidden',
      }),
      false
    );
    assert.equal(
      hasActiveMapKey({
        lens: 'food',
        overlays: { alerts: false, weather: false, labels: 'auto' },
        alertsStatus: 'hidden',
      }),
      true
    );
    assert.equal(
      hasActiveMapKey({
        lens: 'travel',
        overlays: { alerts: false, weather: false, labels: 'auto' },
        alertsStatus: 'hidden',
      }),
      true
    );
    assert.equal(
      hasActiveMapKey({
        lens: 'map',
        overlays: { alerts: false, weather: true, labels: 'auto' },
        alertsStatus: 'hidden',
      }),
      true
    );
    assert.equal(
      hasActiveMapKey({
        lens: 'map',
        overlays: { alerts: true, weather: false, labels: 'auto' },
        alertsStatus: 'live',
      }),
      true
    );
  });

  it('keeps left rail anchored at gutterPx because the lower-left key nudges controls vertically', () => {
    assert.equal(
      computeLeftRailOffsetPx({
        isMobile: false,
        hasKey: true,
        drawerExpanded: true,
        gutterPx: 16,
      }),
      16
    );
    assert.equal(
      computeLeftRailOffsetPx({
        isMobile: false,
        hasKey: true,
        drawerExpanded: false,
        gutterPx: 16,
      }),
      16
    );
    assert.equal(
      computeLeftRailOffsetPx({
        isMobile: false,
        hasKey: false,
        drawerExpanded: true,
        gutterPx: 16,
      }),
      16
    );
    assert.equal(
      computeLeftRailOffsetPx({
        isMobile: true,
        hasKey: true,
        drawerExpanded: true,
        gutterPx: 12,
      }),
      12
    );
  });

  it('caps expanded desktop Map Key at ~25% viewport height with 160px floor and short-screen clamp', () => {
    assert.equal(computeMapKeyMaxHeightPx(900), 225);
    assert.equal(computeMapKeyMaxHeightPx(768), 192);
    assert.equal(computeMapKeyMaxHeightPx(640), 160);
    assert.equal(computeMapKeyMaxHeightPx(500), 160);
    // Clamps below 160px on short tablet viewports so controls never overlap the key
    assert.equal(computeMapKeyMaxHeightPx(560, 130), 130);
    // Preserves compact minimum floor (88px) for extreme heights
    assert.equal(computeMapKeyMaxHeightPx(400, 40), 88);
  });

  it('shifts ranked Food/Travel lists past the expanded lower-left Map Key', () => {
    assert.equal(
      computeRankedListLeftPx({
        isMobile: false,
        hasKey: true,
        drawerExpanded: true,
        gutterPx: 16,
      }),
      268
    );
    assert.equal(
      computeRankedListLeftPx({
        isMobile: false,
        hasKey: true,
        drawerExpanded: false,
        gutterPx: 16,
      }),
      72
    );
    assert.equal(
      computeRankedListLeftPx({
        isMobile: false,
        hasKey: false,
        drawerExpanded: true,
        gutterPx: 16,
      }),
      72
    );
    assert.equal(
      computeRankedListLeftPx({
        isMobile: true,
        hasKey: true,
        drawerExpanded: true,
        gutterPx: 12,
      }),
      68
    );
  });

  it('lifts desktop Map Key above the bottom stack whenever centered dock/bar would collide', () => {
    // 1440px desktop News, no panel: bar starts at (1440-560)/2 = 440 >= 268 -> stays at bottom:16
    assert.equal(
      shouldLiftMapKeyAboveBottomStack({
        isTablet: false,
        viewportWidth: 1440,
        panelInsetRightPx: 0,
        gutterPx: 16,
        bottomCenterWidthPx: 560,
      }),
      false
    );
    // 1024px desktop News, no panel: bar starts at (1024-560)/2 = 232 < 268 -> lifts above stack
    assert.equal(
      shouldLiftMapKeyAboveBottomStack({
        isTablet: false,
        viewportWidth: 1024,
        panelInsetRightPx: 0,
        gutterPx: 16,
        bottomCenterWidthPx: 560,
      }),
      true
    );
    // 1280px desktop News with 416px right panel: canvas 864, bar starts at 152 < 268 -> lifts
    assert.equal(
      shouldLiftMapKeyAboveBottomStack({
        isTablet: false,
        viewportWidth: 1280,
        panelInsetRightPx: 416,
        gutterPx: 16,
        bottomCenterWidthPx: 560,
      }),
      true
    );
    // Tablet always lifts
    assert.equal(
      shouldLiftMapKeyAboveBottomStack({
        isTablet: true,
        viewportWidth: 900,
        panelInsetRightPx: 0,
        gutterPx: 16,
        bottomCenterWidthPx: 320,
      }),
      true
    );
    // 1280px desktop Weather (320px bar above 400px LensDock) + 416px panel -> canvas 864, dock starts at 232 < 268 -> lifts
    assert.equal(
      shouldLiftMapKeyAboveBottomStack({
        isTablet: false,
        viewportWidth: 1280,
        panelInsetRightPx: 416,
        gutterPx: 16,
        bottomCenterWidthPx: 400,
      }),
      true
    );
    // 1520px desktop News + 416px panel + 76px Ora reserve = 492 -> canvas 1028, bar starts at 234 < 268 -> lifts
    assert.equal(
      shouldLiftMapKeyAboveBottomStack({
        isTablet: false,
        viewportWidth: 1520,
        panelInsetRightPx: 492,
        gutterPx: 16,
        bottomCenterWidthPx: 560,
      }),
      true
    );
    // 1024px desktop Weather, no panel, counting 400px LensDock: (1024-400)/2 = 312 >= 268 -> stays at bottom:16
    assert.equal(
      shouldLiftMapKeyAboveBottomStack({
        isTablet: false,
        viewportWidth: 1024,
        panelInsetRightPx: 0,
        gutterPx: 16,
        bottomCenterWidthPx: 400,
      }),
      false
    );
  });

  it('nudges desktop MapControls cleanly above the expanded key and clamps to topClearancePx', () => {
    assert.equal(
      computeDesktopControlsTopPx({
        viewportHeight: 900,
        topClearancePx: 76,
        keyBottomPx: 16,
        keyHeightPx: 225,
        controlsHeightPx: 204,
      }),
      443
    );
    assert.equal(
      computeDesktopControlsTopPx({
        viewportHeight: 420,
        topClearancePx: 76,
        keyBottomPx: 16,
        keyHeightPx: 160,
        controlsHeightPx: 204,
      }),
      76
    );
  });

  it('wires lower-left drawer into MapHudV2, gates inline MapKeyV2 to mobile in LayersMenu, and keeps RankedLists aligned', () => {
    const layersSrc = readFileSync(
      new URL('../../src/components/hud/LayersMenu.tsx', import.meta.url),
      'utf8'
    );
    const hudSrc = readFileSync(
      new URL('../../src/components/hud/MapHudV2.tsx', import.meta.url),
      'utf8'
    );
    const foodListSrc = readFileSync(
      new URL('../../src/components/map/FoodRankedList.tsx', import.meta.url),
      'utf8'
    );
    const travelListSrc = readFileSync(
      new URL('../../src/components/map/TravelRankedList.tsx', import.meta.url),
      'utf8'
    );
    const keySrc = readFileSync(
      new URL('../../src/components/hud/MapKeyV2.tsx', import.meta.url),
      'utf8'
    );

    assert.match(layersSrc, /\{isMobile\s*&&\s*<MapKeyV2\s*\/>\}/);
    assert.equal(hudSrc.includes('data-testid="map-key-drawer"'), true);
    assert.equal(hudSrc.includes('--hud-left-rail-left'), true);
    assert.equal(hudSrc.includes('hasDesktopMapKey && !(isTablet && isAnyDrawerOpen)'), true);
    assert.equal(hudSrc.includes('computeMapKeyMaxHeightPx'), true);
    assert.equal(hudSrc.includes('computeDesktopControlsTopPx'), true);
    assert.equal(hudSrc.includes('computeRankedListLeftPx'), true);
    assert.equal(hudSrc.includes('shouldLiftMapKeyAboveBottomStack'), true);
    assert.equal(hudSrc.includes('--hud-ranked-list-left'), true);
    assert.equal(hudSrc.includes('--hud-ranked-list-bottom-clearance'), true);
    assert.equal(hudSrc.includes('--hud-bottom-stack-top'), true);
    assert.equal(foodListSrc.includes('var(--hud-ranked-list-left'), true);
    assert.equal(foodListSrc.includes('var(--hud-ranked-list-bottom-clearance'), true);
    assert.equal(travelListSrc.includes('var(--hud-ranked-list-left'), true);
    assert.equal(travelListSrc.includes('var(--hud-ranked-list-bottom-clearance'), true);
    assert.equal(hudSrc.includes('-translate-y-1/2'), false);
    assert.equal(hudSrc.includes('setMapKeyHeightPx(0)'), true);
    assert.equal(keySrc.includes('h-11 w-11'), true);
    assert.equal(keySrc.includes('lg:h-9 lg:w-9'), true);
    assert.equal(keySrc.includes('maxHeightPx'), true);
    assert.equal(keySrc.includes('ChevronUp'), true);
    assert.equal(keySrc.includes('ChevronDown'), true);
    assert.equal(keySrc.includes("aria-controls={isOpen ? 'map-key-content' : undefined}"), true);
    assert.equal(keySrc.includes("`${t('hud.expandLegend', language)} (${pill})`"), true);
  });
});
