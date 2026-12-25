import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

describe('MapPanel focus restoration after mobile rail unmount/remount', () => {
  it('captures openerTestId and re-queries the DOM when the original opener node disconnects on mobile', () => {
    const src = readFileSync(
      new URL('../../src/components/hud/MapPanel.tsx', import.meta.url),
      'utf8'
    );

    assert.equal(src.includes('openerTestId'), true, 'MapPanel must capture openerTestId');
    assert.match(
      src,
      /document\.querySelector<HTMLElement>\(\s*`\[data-testid="\$\{openerTestId\}"\]`\s*\)/,
      'MapPanel must re-query opener by data-testid when disconnected'
    );
    assert.match(
      src,
      /requestAnimationFrame/,
      'MapPanel must defer re-query by one frame when remounting controls from full detent'
    );
  });
});
