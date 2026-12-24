import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isSheetExpandAction,
  nextSheetDetent,
  resolveEscapeAction,
  sheetHeightDvh,
  snapDetentFromDrag,
} from '../../src/lib/mapSheet';

describe('Mobile sheet detents and non-drag cycling (Chunk 12)', () => {
  it('cycles peek -> half -> full -> peek, on short screens too (AUD-162)', () => {
    assert.equal(nextSheetDetent('peek'), 'half');
    assert.equal(nextSheetDetent('half'), 'full');
    assert.equal(nextSheetDetent('full'), 'peek');

    assert.equal(sheetHeightDvh('peek'), 30);
    assert.equal(sheetHeightDvh('half'), 50);
    assert.equal(sheetHeightDvh('full'), 92);
  });

  it('reports Expand vs Collapse accessible action accurately', () => {
    assert.equal(isSheetExpandAction('peek'), true);
    assert.equal(isSheetExpandAction('half'), true);
    assert.equal(isSheetExpandAction('full'), false);
  });

  it('snaps drag gestures cleanly and closes on strong downward drag from peek', () => {
    assert.equal(snapDetentFromDrag('peek', -60), 'half');
    assert.equal(snapDetentFromDrag('half', -60), 'full');
    assert.equal(snapDetentFromDrag('full', 50), 'half');
    assert.equal(snapDetentFromDrag('half', 50), 'peek');
    assert.equal(snapDetentFromDrag('peek', 80), 'close');
    assert.equal(snapDetentFromDrag('half', 10), 'half');
  });
});

describe('Unified Escape key priority order (Chunk 12)', () => {
  it('resolves popover -> search -> panel -> bloom -> none strictly', () => {
    assert.equal(
      resolveEscapeAction({
        hasOpenPopover: true,
        hasOpenSearch: true,
        hasOpenPanel: true,
        hasOpenBloom: true,
      }),
      'popover'
    );
    assert.equal(
      resolveEscapeAction({
        hasOpenPopover: false,
        hasOpenSearch: true,
        hasOpenPanel: true,
        hasOpenBloom: true,
      }),
      'search'
    );
    assert.equal(
      resolveEscapeAction({
        hasOpenPopover: false,
        hasOpenSearch: false,
        hasOpenPanel: true,
        hasOpenBloom: true,
      }),
      'panel'
    );
    assert.equal(
      resolveEscapeAction({
        hasOpenPopover: false,
        hasOpenSearch: false,
        hasOpenPanel: false,
        hasOpenBloom: true,
      }),
      'bloom'
    );
    assert.equal(
      resolveEscapeAction({
        hasOpenPopover: false,
        hasOpenSearch: false,
        hasOpenPanel: false,
        hasOpenBloom: false,
      }),
      'none'
    );
    assert.equal(
      resolveEscapeAction({
        hasOpenPopover: false,
        hasOpenSearch: false,
        hasOpenPanel: false,
      }),
      'none'
    );
  });
});
