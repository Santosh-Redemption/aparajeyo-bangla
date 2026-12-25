import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  canShowBottomLeftMapKey,
  computeDesktopControlsTopPx,
  computeLeftRailOffsetPx,
  computeMapKeyMaxHeightPx,
  computeRankedListLeftPx,
  hasActiveMapKey,
  shouldAutoFoldDesktopScrubber,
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

  it('hides bottom-left Map Key into LayersMenu when it would collide with LensDock', () => {
    // 1440px desktop, 380px dock -> dockLeft 530 >= 268 -> fits bottom-left
    assert.equal(
      canShowBottomLeftMapKey({
        isMobile: false,
        viewportWidth: 1440,
        panelInsetRightPx: 0,
        gutterPx: 16,
        dockWidthPx: 380,
      }),
      true
    );
    // 1050px desktop, 380px dock -> dockLeft 335 >= 268 -> fits bottom-left
    assert.equal(
      canShowBottomLeftMapKey({
        isMobile: false,
        viewportWidth: 1050,
        panelInsetRightPx: 0,
        gutterPx: 16,
        dockWidthPx: 380,
      }),
      true
    );
    // 850px narrow desktop, 460px dock (with Alerts button) -> dockLeft 195 < 268 -> hides in LayersMenu
    assert.equal(
      canShowBottomLeftMapKey({
        isMobile: false,
        viewportWidth: 850,
        panelInsetRightPx: 0,
        gutterPx: 16,
        dockWidthPx: 460,
      }),
      false
    );
    // 1280px desktop with 416px right panel (864px canvas), 400px dock -> dockLeft 232 < 268 -> hides in LayersMenu
    assert.equal(
      canShowBottomLeftMapKey({
        isMobile: false,
        viewportWidth: 1280,
        panelInsetRightPx: 416,
        gutterPx: 16,
        dockWidthPx: 400,
      }),
      false
    );
    // Mobile always uses LayersMenu
    assert.equal(
      canShowBottomLeftMapKey({
        isMobile: true,
        viewportWidth: 390,
        panelInsetRightPx: 0,
        gutterPx: 12,
        dockWidthPx: 366,
      }),
      false
    );
  });

  it('auto-folds desktop time scrubber when expanded bar would collide with bottom-left Map Key', () => {
    // 1440px News (592px) -> barLeft 424 >= 268 -> stays expanded
    assert.equal(
      shouldAutoFoldDesktopScrubber({
        hasBottomLeftKey: true,
        viewportWidth: 1440,
        panelInsetRightPx: 0,
        gutterPx: 16,
        expandedBarWidthPx: 592,
      }),
      false
    );
    // 1050px News (592px) -> barLeft 229 < 268 -> auto-folds
    assert.equal(
      shouldAutoFoldDesktopScrubber({
        hasBottomLeftKey: true,
        viewportWidth: 1050,
        panelInsetRightPx: 0,
        gutterPx: 16,
        expandedBarWidthPx: 592,
      }),
      true
    );
    // 1050px Weather (356px) -> barLeft 347 >= 268 -> stays expanded
    assert.equal(
      shouldAutoFoldDesktopScrubber({
        hasBottomLeftKey: true,
        viewportWidth: 1050,
        panelInsetRightPx: 0,
        gutterPx: 16,
        expandedBarWidthPx: 356,
      }),
      false
    );
    // When Map Key is hidden in LayersMenu and bar fits (900 - 32 = 868 >= 592), scrubber does not auto-fold
    assert.equal(
      shouldAutoFoldDesktopScrubber({
        hasBottomLeftKey: false,
        viewportWidth: 900,
        panelInsetRightPx: 0,
        gutterPx: 16,
        expandedBarWidthPx: 592,
      }),
      false
    );
    // 768px tablet + 376px panel (360px available < 592px) -> auto-folds even when Map Key is in LayersMenu
    assert.equal(
      shouldAutoFoldDesktopScrubber({
        hasBottomLeftKey: false,
        viewportWidth: 768,
        panelInsetRightPx: 376,
        gutterPx: 16,
        expandedBarWidthPx: 592,
        barHorizontalInsetPx: 16,
      }),
      true
    );
    // 1024px desktop + 416px panel + 76px symmetric inset (456px available < 592px) -> auto-folds
    assert.equal(
      shouldAutoFoldDesktopScrubber({
        hasBottomLeftKey: false,
        viewportWidth: 1024,
        panelInsetRightPx: 416,
        gutterPx: 16,
        expandedBarWidthPx: 592,
        barHorizontalInsetPx: 76,
      }),
      true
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

  it('wires lower-left drawer into MapHudV2, falls back to inline MapKeyV2 in LayersMenu, and keeps RankedLists aligned', () => {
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

    assert.match(layersSrc, /\{inlineMapKey\s*&&\s*<MapKeyV2\s*\/>\}/);
    assert.equal(hudSrc.includes('data-testid="map-key-drawer"'), true);
    assert.equal(hudSrc.includes('--hud-left-rail-left'), true);
    assert.match(
      hudSrc,
      /hasDesktopMapKey\s*&&\s*canFitBottomLeftKey\s*&&\s*maxKeyRoomPx\s*>=\s*MAP_KEY_COMPACT_MIN_HEIGHT_PX\s*&&\s*!\(isTablet && isAnyDrawerOpen\)/
    );
    assert.equal(hudSrc.includes('showInlineMapKey={isMobile || !showDesktopMapKey}'), true);
    assert.equal(hudSrc.includes('computeMapKeyMaxHeightPx'), true);
    assert.equal(hudSrc.includes('computeDesktopControlsTopPx'), true);
    assert.equal(hudSrc.includes('computeRankedListLeftPx'), true);
    assert.equal(hudSrc.includes('canShowBottomLeftMapKey'), true);
    assert.equal(hudSrc.includes('shouldAutoFoldDesktopScrubber'), true);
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
