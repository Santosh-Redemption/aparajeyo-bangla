import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MAP_COPY } from '../../src/i18n/map';

// তুমি-register forms. The lookahead keeps longer words such as চাওয়া out.
const INFORMAL = /তুমি|তোমা|দেখো|নাও|চলো|করো(?![\u0980-\u09FF])|চাও(?![\u0980-\u09FF])/;

describe('Bangla copy addresses the reader formally (AUD-079)', () => {
  it('has no informal তুমি forms in any map string', () => {
    const offenders = Object.entries(MAP_COPY)
      .filter(([, copy]) => INFORMAL.test(copy.bn))
      .map(([key]) => key);
    assert.deepEqual(offenders, []);
  });

  it('uses the আপনি wording for the start button and the passport tip', () => {
    assert.equal(MAP_COPY['onboarding.startTourCta'].bn, 'ঘুরে দেখা শুরু করুন');
    assert.match(MAP_COPY['onboarding.tourTip.passport'].bn, /আপনার/);
  });
});
