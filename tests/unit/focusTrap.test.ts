import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { trapTabKey } from '../../src/lib/focusTrap';

function setup(count: number, hidden: number[] = []) {
  const focused: string[] = [];
  const items = Array.from({ length: count }, (_, i) => ({
    name: `item${i}`,
    tabIndex: 0,
    getClientRects: () => ({ length: hidden.includes(i) ? 0 : 1 }),
    focus: () => void focused.push(`item${i}`),
  }));
  const container = { querySelectorAll: () => items };
  return { items, container, focused };
}

function press(key: string, shiftKey = false) {
  const seen = { prevented: false, stopped: false };
  return {
    seen,
    event: {
      key,
      shiftKey,
      preventDefault: () => void (seen.prevented = true),
      stopPropagation: () => void (seen.stopped = true),
    },
  };
}

describe('modal focus trap (AUD-083)', () => {
  it('wraps Tab from the last control to the first', () => {
    const { items, container, focused } = setup(3);
    const { event, seen } = press('Tab');
    trapTabKey(event, container, items[2]);
    assert.deepEqual(focused, ['item0']);
    assert.equal(seen.prevented, true);
  });

  it('wraps Shift+Tab from the first control to the last', () => {
    const { items, container, focused } = setup(3);
    const { event } = press('Tab', true);
    trapTabKey(event, container, items[0]);
    assert.deepEqual(focused, ['item2']);
  });

  it('brings focus back in when it has left the dialog', () => {
    const { container, focused } = setup(3);
    trapTabKey(press('Tab').event, container, null);
    trapTabKey(press('Tab', true).event, container, {});
    assert.deepEqual(focused, ['item0', 'item2']);
  });

  it('lets the browser move within the dialog, but hides Tab from the page behind it', () => {
    const { items, container, focused } = setup(3);
    const { event, seen } = press('Tab');
    trapTabKey(event, container, items[0]);
    assert.deepEqual(focused, []);
    assert.equal(seen.prevented, false);
    assert.equal(seen.stopped, true);
  });

  it('skips hidden controls', () => {
    const { items, container, focused } = setup(3, [2]);
    trapTabKey(press('Tab').event, container, items[1]);
    assert.deepEqual(focused, ['item0']);
  });

  it('ignores other keys', () => {
    const { items, container, focused } = setup(2);
    const { event, seen } = press('Enter');
    trapTabKey(event, container, items[1]);
    assert.deepEqual(focused, []);
    assert.equal(seen.stopped, false);
  });
});
