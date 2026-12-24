import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  releaseVelocity,
  resolveSheetRelease,
  sheetSnapCss,
  sheetSnapHeights,
} from '../../src/components/hud/sheetPhysics';

const heights = sheetSnapHeights(844);

const release = (
  start: 'minimized' | 'peek' | 'half' | 'full',
  visible: number,
  velocity: number
) => resolveSheetRelease({ start, visible, velocity, heights });

describe('Mobile sheet snap heights', () => {
  it('fits the low detents to their content', () => {
    assert.deepEqual(heights, { minimized: 70, peek: 132, half: 422, full: 776 });
    assert.equal(sheetSnapHeights(844, 0, 34).peek, 166);
    assert.equal(sheetSnapHeights(844, 0, 0, 'place').peek, 284);
    assert.equal(sheetSnapHeights(844, 0, 0, 'story').peek, 253);
    assert.equal(sheetSnapCss('peek'), 'calc(132px + env(safe-area-inset-bottom, 0px))');
    assert.equal(
      sheetSnapCss('peek', 'place'),
      'calc(max(30dvh, min(284px, 45dvh)) + env(safe-area-inset-bottom, 0px))'
    );
    assert.equal(sheetSnapCss('peek', 'story'), '30dvh');
  });

  // A place header plus its action row is up to 281px; 30dvh of a 667px phone is only 200
  it('keeps the place action row above the fold at peek on small phones', () => {
    const peek = (height: number, safeBottom = 0) => sheetSnapHeights(height, 0, safeBottom, 'place').peek;
    assert.equal(peek(667), 284);
    assert.equal(peek(640), 284);
    assert.equal(peek(667, 34), 318);
    assert.equal(peek(1000), 300);
    // Very short screens: capped, so half stays above peek
    assert.equal(peek(568), 256);
    assert.ok(peek(320) < sheetSnapHeights(320, 0, 0, 'place').half);
  });

  it('keeps full clear of the top safe area', () => {
    assert.equal(sheetSnapHeights(844, 90).full, 746);
  });

  it('lets a short landscape screen expand to 92dvh, not stop at half (AUD-162)', () => {
    const short = sheetSnapHeights(375);
    assert.equal(sheetSnapCss('full'), '92dvh');
    assert.equal(short.full, 345);
    // Handle 24px + compact name row 48px + tab bar 52px leaves at least 150px of content
    assert.ok(short.full - (24 + 48 + 52) >= 150);
    assert.equal(
      resolveSheetRelease({ start: 'half', visible: 260, velocity: -0.8, heights: short }),
      'full'
    );
    assert.equal(
      resolveSheetRelease({ start: 'half', visible: 320, velocity: 0, heights: short }),
      'full'
    );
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
    const place = sheetSnapHeights(844, 0, 0, 'place');
    const let_go = (visible: number, velocity: number) =>
      resolveSheetRelease({
        start: 'peek',
        visible,
        velocity,
        heights: place,
        canMinimize: false,
      });
    assert.equal(let_go(230, 0.7), 'close');
    assert.equal(let_go(210, 0), 'peek');
    assert.equal(let_go(120, 0), 'close');
  });
});
