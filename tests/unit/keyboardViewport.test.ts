import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveViewport } from '../../src/components/hud/sheetPhysics';

const open = (width: number, height: number) => resolveViewport(null, { width, height }, false);

describe('the keyboard does not make a phone "short" (AUD-167)', () => {
  it('keeps a portrait phone tall while a text box has focus and the keyboard takes height', () => {
    const before = open(390, 844);
    const typing = resolveViewport(before, { width: 390, height: 460 }, true);
    assert.equal(typing.isShort, false);
    assert.equal(typing.height, 460, 'layout still uses the real height');
  });

  it('holds even when the keyboard leaves the screen wider than tall', () => {
    const typing = resolveViewport(open(412, 780), { width: 412, height: 380 }, true);
    assert.equal(typing.isShort, false);
  });

  it('does not call a portrait screen short when it opens with a focused box', () => {
    assert.equal(resolveViewport(null, { width: 390, height: 460 }, true).isShort, false);
  });

  it('still calls a landscape phone short, typing or not', () => {
    assert.equal(open(667, 375).isShort, true);
    assert.equal(resolveViewport(open(667, 375), { width: 667, height: 200 }, true).isShort, true);
  });

  it('forgets the old height on rotation and once typing ends', () => {
    const typing = resolveViewport(open(390, 844), { width: 390, height: 460 }, true);
    assert.equal(resolveViewport(typing, { width: 844, height: 390 }, true).isShort, true);
    assert.equal(resolveViewport(typing, { width: 390, height: 460 }, false).isShort, true);
  });
});
