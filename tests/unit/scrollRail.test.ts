import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  avoidRailSlivers,
  getRailEdges,
  getRailScrollTarget,
  nextRailIndex,
} from '../../src/components/hud/primitives/ScrollRail';

describe('ScrollRail edge fades', () => {
  it('fades only the sides that hide content', () => {
    assert.deepEqual(getRailEdges(0, 300, 300), { start: false, end: false });
    assert.deepEqual(getRailEdges(0, 300, 500), { start: false, end: true });
    assert.deepEqual(getRailEdges(100, 300, 500), { start: true, end: true });
    assert.deepEqual(getRailEdges(200, 300, 500), { start: true, end: false });
  });

  it('ignores sub-pixel scroll positions', () => {
    assert.deepEqual(getRailEdges(0.5, 300, 300.7), { start: false, end: false });
  });
});

describe('ScrollRail tablist keys', () => {
  it('wraps on Left and Right and jumps on Home and End', () => {
    assert.equal(nextRailIndex(5, 'ArrowRight', 6), 0);
    assert.equal(nextRailIndex(0, 'ArrowLeft', 6), 5);
    assert.equal(nextRailIndex(3, 'Home', 6), 0);
    assert.equal(nextRailIndex(1, 'End', 6), 5);
  });

  it('leaves vertical arrows and other keys to the browser', () => {
    assert.equal(nextRailIndex(1, 'ArrowDown', 6), null);
    assert.equal(nextRailIndex(1, 'Tab', 6), null);
    assert.equal(nextRailIndex(0, 'End', 0), null);
  });
});

describe('ScrollRail slivers', () => {
  // 100px items with no gaps: 0, 100, 200, ...
  const items = Array.from({ length: 6 }, (_, i) => ({ left: i * 100, width: 100 }));
  const rail = { items, clientWidth: 350, scrollWidth: 600 };

  it('keeps a position with no sliver', () => {
    assert.equal(avoidRailSlivers({ ...rail, activeIndex: 2, target: 100 }), 100);
  });

  it('moves just enough to clear a sliver on either side', () => {
    // At 60 the right edge shows 10px of the item at 400
    assert.equal(avoidRailSlivers({ ...rail, activeIndex: 2, target: 60 }), 50);
    // At 90 the left edge shows 10px of the item at 0
    assert.equal(avoidRailSlivers({ ...rail, activeIndex: 2, target: 90 }), 100);
  });

  it('keeps the target when the peeks leave no room to move', () => {
    assert.equal(avoidRailSlivers({ ...rail, clientWidth: 310, activeIndex: 0, target: 0 }), 0);
  });
});

describe('ScrollRail active item scroll', () => {
  const rail = { clientWidth: 300, scrollWidth: 600 };

  it('stays put when both neighbours already peek', () => {
    assert.equal(getRailScrollTarget({ ...rail, scrollLeft: 0, itemLeft: 100, itemWidth: 80 }), 0);
  });

  it('leaves a 48px peek past whichever edge it was near', () => {
    assert.equal(getRailScrollTarget({ ...rail, scrollLeft: 0, itemLeft: 320, itemWidth: 80 }), 148);
    assert.equal(getRailScrollTarget({ ...rail, scrollLeft: 300, itemLeft: 200, itemWidth: 80 }), 152);
  });

  it('centres an item too wide for a peek on both sides', () => {
    assert.equal(getRailScrollTarget({ ...rail, scrollLeft: 0, itemLeft: 200, itemWidth: 240 }), 170);
  });

  it('never scrolls past either end', () => {
    assert.equal(getRailScrollTarget({ ...rail, scrollLeft: 200, itemLeft: 4, itemWidth: 80 }), 0);
    assert.equal(getRailScrollTarget({ ...rail, scrollLeft: 0, itemLeft: 516, itemWidth: 80 }), 300);
  });
});
