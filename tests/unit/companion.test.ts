import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPANION_NAME,
  COMPANION_STATES,
  COMPANION_STATE_META,
  ROYAL_BENGAL_PALETTE,
  resolveCompanionState,
  type CompanionStateInputs,
} from '../../src/components/companion';

const BASE_INPUTS: CompanionStateInputs = {
  debugOverride: null,
  minimized: false,
  hasCriticalAlert: false,
  chatHasError: false,
  chatWarming: false,
  chatWaitingFirstToken: false,
  dataLoading: false,
  chatStreaming: false,
  hudProcessing: false,
  chatWriting: false,
  inputWriting: false,
  notifyPulse: false,
};

describe('Ora Chatbot HUD Companion', () => {
  it('defines Ora bilingual branding and non-empty EN/BN metadata for all 9 states', () => {
    assert.equal(COMPANION_NAME.en, 'Ora');
    assert.equal(COMPANION_NAME.bn, 'অরা');
    assert.equal(COMPANION_STATES.length, 9);
    for (const st of COMPANION_STATES) {
      const meta = COMPANION_STATE_META[st];
      assert.ok(meta.label_en.length > 0);
      assert.ok(meta.label_bn.length > 0);
      assert.ok(meta.status_en.length > 0);
      assert.ok(meta.status_bn.length > 0);
    }
  });

  it('resolves priority order cleanly across idle, guide, notify, celebrate, writing, processing, loading, critical, minimized, and debug', () => {
    assert.equal(resolveCompanionState(BASE_INPUTS), 'idle');
    assert.equal(resolveCompanionState({ ...BASE_INPUTS, guideActive: true }), 'guide');
    assert.equal(
      resolveCompanionState({ ...BASE_INPUTS, guideActive: true, notifyPulse: true }),
      'notify'
    );
    assert.equal(
      resolveCompanionState({ ...BASE_INPUTS, notifyPulse: true, celebratePulse: true }),
      'celebrate'
    );
    assert.equal(
      resolveCompanionState({ ...BASE_INPUTS, celebratePulse: true, hasCriticalAlert: true }),
      'critical'
    );
    assert.equal(
      resolveCompanionState({ ...BASE_INPUTS, notifyPulse: true, chatWriting: true }),
      'writing'
    );
    assert.equal(
      resolveCompanionState({ ...BASE_INPUTS, chatWriting: true, chatStreaming: true }),
      'processing'
    );
    assert.equal(
      resolveCompanionState({ ...BASE_INPUTS, chatStreaming: true, chatWarming: true }),
      'loading'
    );
    assert.equal(
      resolveCompanionState({ ...BASE_INPUTS, chatWarming: true, chatHasError: true }),
      'critical'
    );
    assert.equal(
      resolveCompanionState({ ...BASE_INPUTS, hasCriticalAlert: true, minimized: true }),
      'minimized'
    );
    assert.equal(
      resolveCompanionState({
        ...BASE_INPUTS,
        minimized: true,
        debugOverride: 'processing',
      }),
      'processing'
    );
  });

  it('uses Royal Bengal Tiger tawny-orange, obsidian stripe, and ivory eye colors', () => {
    assert.equal(ROYAL_BENGAL_PALETTE.coatLight, '#DF6B0E');
    assert.equal(ROYAL_BENGAL_PALETTE.coatDark, '#F08218');
    assert.equal(ROYAL_BENGAL_PALETTE.stripe, '#1A1008');
    assert.equal(ROYAL_BENGAL_PALETTE.eyeFill, '#FFFBEB');
    assert.equal(ROYAL_BENGAL_PALETTE.eyeStroke, '#1A1008');
  });
});
