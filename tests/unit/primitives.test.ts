import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getSegmentedTabIndex,
  nextSegmentedIndex,
} from '../../src/components/hud/primitives/SegmentedControl';
import {
  isOutsideElement,
  isPopoverDismissKey,
} from '../../src/components/hud/primitives/Popover';
import { shouldToggleSwitchKey } from '../../src/components/hud/primitives/Switch';

describe('SegmentedControl keyboard behaviour', () => {
  it('wraps cleanly on ArrowRight / ArrowDown and ArrowLeft / ArrowUp', () => {
    assert.equal(nextSegmentedIndex(0, 'ArrowRight', 3), 1);
    assert.equal(nextSegmentedIndex(2, 'ArrowRight', 3), 0);
    assert.equal(nextSegmentedIndex(1, 'ArrowDown', 3), 2);
    assert.equal(nextSegmentedIndex(0, 'ArrowLeft', 3), 2);
    assert.equal(nextSegmentedIndex(2, 'ArrowUp', 3), 1);
  });

  it('jumps to first/last on Home/End and ignores unrelated keys', () => {
    assert.equal(nextSegmentedIndex(2, 'Home', 3), 0);
    assert.equal(nextSegmentedIndex(0, 'End', 3), 2);
    assert.equal(nextSegmentedIndex(1, 'Tab', 3), null);
    assert.equal(nextSegmentedIndex(0, 'Enter', 3), null);
  });

  it('applies roving tabindex (0 for selected, -1 for others)', () => {
    assert.equal(getSegmentedTabIndex(true), 0);
    assert.equal(getSegmentedTabIndex(false), -1);
  });
});

describe('Popover dismiss & outside-click behaviour', () => {
  it('dismisses on Escape only', () => {
    assert.equal(isPopoverDismissKey('Escape'), true);
    assert.equal(isPopoverDismissKey('Enter'), false);
    assert.equal(isPopoverDismissKey('Tab'), false);
  });

  it('detects outside clicks cleanly', () => {
    const insideNode = { id: 'inside' };
    const outsideNode = { id: 'outside' };
    const container = {
      contains: (node: unknown) => node === insideNode,
    };
    assert.equal(isOutsideElement(container, insideNode), false);
    assert.equal(isOutsideElement(container, outsideNode), true);
    assert.equal(isOutsideElement(null, outsideNode), false);
  });
});

describe('Switch keyboard behaviour', () => {
  it('toggles on Space and Enter, ignoring other keys', () => {
    assert.equal(shouldToggleSwitchKey(' '), true);
    assert.equal(shouldToggleSwitchKey('Spacebar'), true);
    assert.equal(shouldToggleSwitchKey('Enter'), true);
    assert.equal(shouldToggleSwitchKey('Escape'), false);
    assert.equal(shouldToggleSwitchKey('ArrowRight'), false);
  });
});
