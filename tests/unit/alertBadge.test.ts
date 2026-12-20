import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addSeenAlertIds,
  formatBadgeCount,
  readSeenAlertIds,
} from '../../src/components/hud/alertBadge';
import { placePortalPanel } from '../../src/components/hud/primitives/Popover';

function memoryStorage(initial?: string) {
  let value = initial ?? null;
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => {
      value = next;
    },
  };
}

describe('alert badge', () => {
  it('caps the count at 99+ in both languages', () => {
    assert.equal(formatBadgeCount(7, 'en'), '7');
    assert.equal(formatBadgeCount(99, 'en'), '99');
    assert.equal(formatBadgeCount(100, 'en'), '99+');
    assert.equal(formatBadgeCount(100, 'bn'), '৯৯+');
  });

  it('stores seen ids and returns the same set when nothing is new', () => {
    const storage = memoryStorage();
    const seen = addSeenAlertIds(new Set(), ['a', 'b'], storage);
    assert.deepEqual([...readSeenAlertIds(storage)], ['a', 'b']);
    assert.equal(addSeenAlertIds(seen, ['b'], storage), seen);
  });

  it('drops the oldest ids first, and never a loaded one', () => {
    const old = new Set(Array.from({ length: 1000 }, (_, i) => `old-${i}`));
    const next = addSeenAlertIds(old, ['old-0', 'new'], memoryStorage());
    assert.equal(next.size, 1000);
    assert.equal(next.has('old-0'), true);
    assert.equal(next.has('old-1'), false);
    assert.equal(next.has('new'), true);
  });

  it('survives blocked or corrupt storage', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    assert.equal(readSeenAlertIds(blocked).size, 0);
    assert.equal(addSeenAlertIds(new Set(), ['a'], blocked).has('a'), true);
    assert.equal(readSeenAlertIds(memoryStorage('{oops')).size, 0);
    assert.equal(readSeenAlertIds(memoryStorage('{"a":1}')).size, 0);
  });
});

describe('placePortalPanel', () => {
  const viewport = { width: 360, height: 640 };

  it('keeps a bottom popover under its trigger and inside a narrow screen', () => {
    const trigger = { left: 258, right: 302, top: 12, bottom: 56 };
    const place = placePortalPanel(trigger, { width: 336, height: 900 }, viewport, 'bottom', 'end');
    assert.deepEqual(place, { left: 12, top: 64, maxHeight: 564 });
  });

  it('moves a tall side popover up so it ends inside the screen', () => {
    const trigger = { left: 16, right: 60, top: 300, bottom: 344 };
    const place = placePortalPanel(trigger, { width: 272, height: 400 }, viewport, 'right', 'start');
    assert.deepEqual(place, { left: 68, top: 228, maxHeight: 564 });
  });
});
