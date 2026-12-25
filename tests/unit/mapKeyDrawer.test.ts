import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  computeDesktopControlsTopPx,
  computeLeftRailOffsetPx,
  computeMapKeyMaxHeightPx,
  hasActiveMapKey,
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

  it('caps expanded desktop Map Key at ~25% viewport height with a 160px floor', () => {
    assert.equal(computeMapKeyMaxHeightPx(900), 225);
    assert.equal(computeMapKeyMaxHeightPx(768), 192);
    assert.equal(computeMapKeyMaxHeightPx(640), 160);
    assert.equal(computeMapKeyMaxHeightPx(500), 160);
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
    assert.equal(hudSrc.includes('--hud-bottom-stack-top'), true);
    assert.equal(foodListSrc.includes('var(--hud-left-rail-left'), true);
    assert.equal(travelListSrc.includes('var(--hud-left-rail-left'), true);
    assert.equal(keySrc.includes('h-11 w-11'), true);
    assert.equal(keySrc.includes('lg:h-9 lg:w-9'), true);
    assert.equal(keySrc.includes('maxHeightPx'), true);
    assert.equal(keySrc.includes('ChevronUp'), true);
    assert.equal(keySrc.includes('ChevronDown'), true);
    assert.equal(keySrc.includes("aria-controls={isOpen ? 'map-key-content' : undefined}"), true);
    assert.equal(keySrc.includes("`${t('hud.expandLegend', language)} (${pill})`"), true);
  });
});
