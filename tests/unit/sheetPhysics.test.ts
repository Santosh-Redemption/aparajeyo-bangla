import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  releaseVelocity,
  resolveSheetRelease,
  sheetSnapHeights,
} from '../../src/components/hud/sheetPhysics';

const heights = sheetSnapHeights(844, false);

const release = (
  start: 'peek' | 'half' | 'full',
  visible: number,
  velocity: number,
  isShort = false
) => resolveSheetRelease({ start, visible, velocity, heights, isShort });

describe('Mobile sheet snap heights', () => {
  it('uses 30 / 50 / 92 percent of the viewport and caps full at half when short', () => {
    assert.deepEqual(heights, { peek: 253, half: 422, full: 776 });
    assert.equal(sheetSnapHeights(400, true).full, sheetSnapHeights(400, true).half);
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
  it('fast flick up goes straight to full, skipping half', () => {
    assert.equal(release('peek', 300, -1.4), 'full');
    assert.equal(release('half', 450, -0.8), 'full');
    assert.equal(release('peek', 300, -1.4, true), 'half');
  });

  it('slow drag settles on the nearest detent', () => {
    assert.equal(release('peek', 400, -0.2), 'half');
    assert.equal(release('peek', 300, -0.1), 'peek');
    assert.equal(release('half', 650, -0.2), 'full');
    assert.equal(release('full', 440, 0.2), 'half');
  });

  it('fast flick down from full collapses past half to peek', () => {
    assert.equal(release('full', 700, 0.9), 'peek');
    assert.equal(release('full', 700, 2), 'peek');
  });

  it('closes on a flick down from peek or a strong flick from half', () => {
    assert.equal(release('peek', 230, 0.7), 'close');
    assert.equal(release('half', 360, 1.6), 'close');
    assert.equal(release('half', 360, 0.7), 'peek');
  });

  it('closes when released well below peek', () => {
    assert.equal(release('peek', 120, 0), 'close');
    assert.equal(release('peek', 210, 0), 'peek');
  });
});
