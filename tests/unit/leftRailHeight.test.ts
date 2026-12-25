import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDesktopControlsTopPx,
  computeLeftRailHeights,
} from '../../src/components/hud/mapKeyHelpers';

describe('computeLeftRailHeights', () => {
  it('returns base heights when there are no active developing events', () => {
    assert.deepEqual(
      computeLeftRailHeights({ isMobile: false, hasDevelopingEvents: false }),
      { fullHeightPx: 204, compactHeightPx: 132 }
    );
    assert.deepEqual(
      computeLeftRailHeights({ isMobile: true, hasDevelopingEvents: false }),
      { fullHeightPx: 198, compactHeightPx: 122 }
    );
  });

  it('adds the detached trigger slot height and gap when developing events are active', () => {
    assert.deepEqual(
      computeLeftRailHeights({ isMobile: false, hasDevelopingEvents: true }),
      { fullHeightPx: 258, compactHeightPx: 186 }
    );
    assert.deepEqual(
      computeLeftRailHeights({ isMobile: true, hasDevelopingEvents: true }),
      { fullHeightPx: 244, compactHeightPx: 168 }
    );
  });

  it('nudges desktop rail upward above expanded MapKeyV2 without crossing topClearancePx', () => {
    const withDev = computeLeftRailHeights({ isMobile: false, hasDevelopingEvents: true });
    const topWithRoom = computeDesktopControlsTopPx({
      viewportHeight: 900,
      topClearancePx: 120,
      keyBottomPx: 16,
      keyHeightPx: 225,
      controlsHeightPx: withDev.fullHeightPx,
    });
    assert.equal(topWithRoom, 900 - 16 - 225 - 12 - 258);
    assert.ok(topWithRoom >= 120);

    const topClamped = computeDesktopControlsTopPx({
      viewportHeight: 560,
      topClearancePx: 140,
      keyBottomPx: 16,
      keyHeightPx: 200,
      controlsHeightPx: withDev.fullHeightPx,
    });
    assert.equal(topClamped, 140);
  });
});
