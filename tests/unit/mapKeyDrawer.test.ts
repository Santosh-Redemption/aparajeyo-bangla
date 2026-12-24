import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  computeLeftRailOffsetPx,
  hasActiveMapKey,
} from '../../src/components/hud/mapKeyHelpers';

describe('MapKeyV2 Option C drawer helpers and layout contracts', () => {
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

  it('computes left rail offset beside expanded drawer only on non-mobile with active key', () => {
    assert.equal(
      computeLeftRailOffsetPx({
        isMobile: false,
        hasKey: true,
        drawerExpanded: true,
        gutterPx: 16,
      }),
      268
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

  it('wires Option C drawer into MapHudV2, gates inline MapKeyV2 to mobile in LayersMenu, and shifts RankedLists', () => {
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
    assert.equal(hudSrc.includes('--hud-bottom-stack-top'), true);
    assert.equal(foodListSrc.includes('var(--hud-left-rail-left'), true);
    assert.equal(travelListSrc.includes('var(--hud-left-rail-left'), true);
    assert.equal(keySrc.includes('h-11 w-11'), true);
    assert.equal(keySrc.includes('lg:h-9 lg:w-9'), true);
    assert.equal(keySrc.includes("aria-controls={isOpen ? 'map-key-content' : undefined}"), true);
    assert.equal(keySrc.includes("`${t('hud.expandLegend', language)} (${pill})`"), true);
  });
});
