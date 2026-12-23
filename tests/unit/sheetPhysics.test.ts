import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  releaseVelocity,
  resolveSheetRelease,
  sheetSnapCss,
  sheetSnapHeights,
} from '../../src/components/hud/sheetPhysics';

const heights = sheetSnapHeights(844, false);

const release = (
  start: 'minimized' | 'peek' | 'half' | 'full',
  visible: number,
  velocity: number,
  isShort = false
) => resolveSheetRelease({ start, visible, velocity, heights, isShort });

describe('Mobile sheet snap heights', () => {
  it('fits the low detents to their content and caps full at half when short', () => {
    assert.deepEqual(heights, { minimized: 70, peek: 132, half: 422, full: 776 });
    assert.equal(sheetSnapHeights(400, true).full, sheetSnapHeights(400, true).half);
    assert.equal(sheetSnapHeights(844, false, 0, 34).peek, 166);
    assert.equal(sheetSnapHeights(844, false, 0, 0, false).peek, 253);
    assert.equal(sheetSnapCss('peek', false), 'calc(132px + env(safe-area-inset-bottom, 0px))');
    assert.equal(sheetSnapCss('peek', false, false), '30dvh');
    assert.equal(sheetSnapCss('full', true), '50dvh');
  });

  it('keeps full clear of the top safe area', () => {
    assert.equal(sheetSnapHeights(844, false, 90).full, 746);
  });
});

describe('Release velocity', () => {
  it('measures px/ms over the last 100ms only, positive downward', () => {
    const samples = [
      { y: 100, t: 0 },
      { y: 600, t: 500 },
      { y: 550, t: 540 },
      { y: 500, t: 580 },
    ];
    assert.equal(releaseVelocity(samples, 580), -1.25);
  });

  it('still reads a flick when a slow frame leaves one sample in the window', () => {
    assert.equal(releaseVelocity([{ y: 600, t: 0 }, { y: 480, t: 120 }], 130), -1);
  });

  it('is zero when the finger held still before lifting', () => {
    assert.equal(releaseVelocity([{ y: 500, t: 0 }, { y: 300, t: 50 }], 400), 0);
  });

  it('is zero when a fast flick is followed by a brief pause before lifting', () => {
    assert.equal(releaseVelocity([{ y: 600, t: 0 }, { y: 400, t: 16 }], 106), 0);
  });
});

describe('Release snapping', () => {
  it('fast flick up goes straight to full from any detent', () => {
    assert.equal(release('minimized', 120, -0.8), 'full');
    assert.equal(release('peek', 300, -1.4), 'full');
    assert.equal(release('half', 450, -0.8), 'full');
    assert.equal(release('peek', 300, -1.4, true), 'half');
  });

  it('peek: gentle swipe down minimizes', () => {
    assert.equal(release('peek', 100, 0), 'minimized');
    assert.equal(release('peek', 100, 0.3), 'minimized');
    assert.equal(release('peek', 110, 0.9), 'minimized');
    assert.equal(release('peek', 125, 0.1), 'peek');
  });

  it('peek: long or strong swipe down closes', () => {
    assert.equal(release('peek', 30, 0), 'close');
    assert.equal(release('peek', 110, 1.15), 'close');
  });

  it('peek: slow drag up goes to half', () => {
    assert.equal(release('peek', 200, -0.2), 'half');
    assert.equal(release('peek', 160, -0.1), 'peek');
  });

  it('minimized: swipe up returns to peek, swipe down closes', () => {
    assert.equal(release('minimized', 110, -0.3), 'peek');
    assert.equal(release('minimized', 75, 0), 'minimized');
    assert.equal(release('minimized', 45, 0), 'close');
    assert.equal(release('minimized', 65, 0.6), 'close');
  });

  it('half and full step down', () => {
    assert.equal(release('full', 440, 0.2), 'half');
    assert.equal(release('half', 150, 0.2), 'peek');
    assert.equal(release('full', 700, 2), 'peek');
    assert.equal(release('full', 100, 0.8), 'minimized');
    assert.equal(release('half', 360, 0.7), 'peek');
    assert.equal(release('half', 360, 1.6), 'minimized');
    assert.equal(release('half', 100, 1.6), 'close');
  });

  it('place sheets have no minimized step', () => {
    const place = sheetSnapHeights(844, false, 0, 0, false);
    const let_go = (visible: number, velocity: number) =>
      resolveSheetRelease({
        start: 'peek',
        visible,
        velocity,
        heights: place,
        isShort: false,
        canMinimize: false,
      });
    assert.equal(let_go(230, 0.7), 'close');
    assert.equal(let_go(210, 0), 'peek');
    assert.equal(let_go(120, 0), 'close');
  });
});
