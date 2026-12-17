import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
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

describe('ScrollRail active item scroll', () => {
  const rail = { clientWidth: 300, scrollWidth: 600 };

  it('stays put when the item is already clear of both fades', () => {
    assert.equal(getRailScrollTarget({ ...rail, scrollLeft: 0, itemLeft: 100, itemWidth: 80 }), 0);
  });

  it('keeps the item 24px inside whichever edge it was past', () => {
    assert.equal(getRailScrollTarget({ ...rail, scrollLeft: 0, itemLeft: 320, itemWidth: 80 }), 124);
    assert.equal(getRailScrollTarget({ ...rail, scrollLeft: 300, itemLeft: 200, itemWidth: 80 }), 176);
  });

  it('never scrolls past either end', () => {
    assert.equal(getRailScrollTarget({ ...rail, scrollLeft: 200, itemLeft: 4, itemWidth: 80 }), 0);
    assert.equal(getRailScrollTarget({ ...rail, scrollLeft: 0, itemLeft: 516, itemWidth: 80 }), 300);
  });
});
