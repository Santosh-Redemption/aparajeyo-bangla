import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  effectiveSheetDetent,
  isSheetExpandAction,
  nextSheetDetent,
  resolveEscapeAction,
  sheetHeightDvh,
  snapDetentFromDrag,
} from '../../src/lib/mapSheet';

describe('Mobile sheet detents and non-drag cycling (Chunk 12)', () => {
  it('cycles peek -> half -> full -> peek on normal viewports and caps at half when height < 500px', () => {
    assert.equal(nextSheetDetent('peek', false), 'half');
    assert.equal(nextSheetDetent('half', false), 'full');
    assert.equal(nextSheetDetent('full', false), 'peek');

    assert.equal(nextSheetDetent('peek', true), 'half');
    assert.equal(nextSheetDetent('half', true), 'peek');
    assert.equal(effectiveSheetDetent('full', true), 'half');

    assert.equal(sheetHeightDvh('peek', false), 30);
    assert.equal(sheetHeightDvh('half', false), 50);
    assert.equal(sheetHeightDvh('full', false), 92);
    assert.equal(sheetHeightDvh('full', true), 50);
  });

  it('reports Expand vs Collapse accessible action accurately', () => {
    assert.equal(isSheetExpandAction('peek', false), true);
    assert.equal(isSheetExpandAction('half', false), true);
    assert.equal(isSheetExpandAction('full', false), false);

    assert.equal(isSheetExpandAction('peek', true), true);
    assert.equal(isSheetExpandAction('half', true), false);
  });

  it('snaps drag gestures cleanly and closes on strong downward drag from peek', () => {
    assert.equal(snapDetentFromDrag('peek', -60, false), 'half');
    assert.equal(snapDetentFromDrag('half', -60, false), 'full');
    assert.equal(snapDetentFromDrag('half', -60, true), 'half');
    assert.equal(snapDetentFromDrag('full', 50, false), 'half');
    assert.equal(snapDetentFromDrag('half', 50, false), 'peek');
    assert.equal(snapDetentFromDrag('peek', 80, false), 'close');
    assert.equal(snapDetentFromDrag('half', 10, false), 'half');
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
