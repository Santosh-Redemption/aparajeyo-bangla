import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dismissAlertId, readDismissedAlertIds } from '../../src/lib/alerts';
import {
  hasDismissedFirstRunHint,
  markFirstRunHintDismissed,
} from '../../src/lib/panelHelpers';
import {
  readStoredLanguage,
  readStoredTheme,
  useMapStore,
} from '../../src/store/useMapStore';

/** Simulates a browser with site data blocked: reading the storage getter throws. */
function withBlockedStorage(fn: () => void): void {
  const prevWindow = globalThis.window;
  const blocked = {} as Record<string, unknown>;
  for (const name of ['localStorage', 'sessionStorage']) {
    Object.defineProperty(blocked, name, {
      configurable: true,
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
  }
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: blocked,
  });
  try {
    fn();
  } finally {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: prevWindow,
    });
  }
}

describe('blocked browser storage (SecurityError on window.localStorage / sessionStorage)', () => {
  it('useMapStore readStorage/writeStorage do not throw', () => {
    withBlockedStorage(() => {
      assert.equal(readStoredTheme(), null);
      assert.equal(readStoredLanguage(), null);
      assert.doesNotThrow(() => useMapStore.getState().setTheme('dark'));
      assert.doesNotThrow(() => useMapStore.getState().setLanguage('en'));
      assert.doesNotThrow(() => useMapStore.getState().hydratePreferences());
    });
  });

  it('first-run hint helpers fall back to "not dismissed" without throwing', () => {
    withBlockedStorage(() => {
      assert.equal(hasDismissedFirstRunHint(), false);
      assert.doesNotThrow(() => markFirstRunHintDismissed());
    });
  });

  it('dismissed alert helpers fall back to in-memory results without throwing', () => {
    withBlockedStorage(() => {
      assert.equal(readDismissedAlertIds().size, 0);
      const next = dismissAlertId('alert-1');
      assert.deepEqual(Array.from(next), ['alert-1']);
    });
  });
});
