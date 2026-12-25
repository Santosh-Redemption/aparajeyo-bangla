import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createOverlayHistory,
  pushPanelEntry,
  settleHistoryAfterOverlayPop,
  type MobileOverlay,
} from '@/lib/overlayHistory';

type State = Record<string, unknown> | null;

/** Browser history with `back()` deferred until `flush()`, as `popstate` is. */
function fakeHistory(url = '/') {
  const entries: Array<{ state: State; url: string }> = [{ state: { __NA: true }, url }];
  let index = 0;
  let pendingBacks = 0;
  const history = {
    get state() {
      return entries[index].state;
    },
    pushState(state: unknown, _unused: string, next?: string | URL | null) {
      entries.splice(index + 1);
      entries.push({ state: state as State, url: String(next ?? entries[index].url) });
      index += 1;
    },
    replaceState(state: unknown, _unused: string, next?: string | URL | null) {
      entries[index] = { state: state as State, url: String(next ?? entries[index].url) };
    },
    back() {
      pendingBacks += 1;
    },
  };
  return {
    history,
    entries,
    url: () => entries[index].url,
    depth: () => index,
    pending: () => pendingBacks,
    /** The user presses Back, or a queued `history.back()` lands. */
    pop() {
      if (pendingBacks > 0) pendingBacks -= 1;
      index -= 1;
    },
  };
}

function setup(url = '/') {
  const browser = fakeHistory(url);
  const closed: MobileOverlay[] = [];
  const overlays = createOverlayHistory(() => browser.history, () => browser.url());
  const sync = (...open: MobileOverlay[]) => overlays.sync(open, (name) => closed.push(name));
  const userBack = () => {
    browser.pop();
    return overlays.handlePopstate();
  };
  return { browser, overlays, closed, sync, userBack };
}

describe('mobile Back closes overlays (AUD-164)', () => {
  it('pushes one entry on open and closes that overlay on Back', () => {
    const t = setup();
    t.sync('layers');
    t.sync('layers');
    assert.equal(t.browser.depth(), 1);
    assert.equal(t.browser.history.state?.abOverlay, 'layers');
    assert.equal(t.userBack(), true);
    assert.deepEqual(t.closed, ['layers']);
    assert.equal(t.browser.depth(), 0);
    t.sync();
    assert.equal(t.browser.pending(), 0);
  });

  it('pops its entry when closed by × without closing anything twice', () => {
    const t = setup();
    t.sync('ora');
    t.sync();
    assert.equal(t.browser.pending(), 1);
    assert.equal(t.userBack(), true);
    assert.deepEqual(t.closed, []);
    assert.equal(t.browser.depth(), 0);
    assert.equal(t.overlays.handlePopstate(), false);
  });

  it('closes only the top overlay', () => {
    const t = setup();
    t.sync('ora');
    t.sync('ora', 'passport');
    t.userBack();
    assert.deepEqual(t.closed, ['passport']);
    t.sync('ora');
    t.userBack();
    assert.deepEqual(t.closed, ['passport', 'ora']);
    assert.equal(t.browser.depth(), 0);
  });

  it('reuses the entry when one overlay swaps for another', () => {
    const t = setup();
    t.sync('layers');
    t.sync('passport');
    assert.equal(t.browser.depth(), 1);
    assert.equal(t.browser.pending(), 0);
    assert.equal(t.browser.history.state?.abOverlay, 'passport');
  });

  it('waits for its own back before pushing a reopened overlay', () => {
    const t = setup();
    t.sync('layers');
    t.sync();
    t.sync('layers');
    assert.equal(t.browser.pending(), 1);
    t.userBack();
    assert.equal(t.browser.depth(), 1);
    assert.equal(t.browser.history.state?.abOverlay, 'layers');
  });

  it('leaves ordinary Back to the URL sync', () => {
    const t = setup();
    t.browser.history.pushState({ abNav: 'panel' }, '', '/?d=dhaka');
    t.sync();
    assert.equal(t.userBack(), false);
  });

  it('skips a dead overlay entry left in the history', () => {
    const t = setup();
    t.sync('ora');
    t.sync('ora', 'passport');
    t.sync('passport'); // Ora closed from underneath
    t.userBack(); // closes Passport, lands on Ora's dead entry
    assert.deepEqual(t.closed, ['passport']);
    t.sync();
    assert.equal(t.browser.pending(), 1);
    t.userBack();
    assert.equal(t.browser.depth(), 0);
  });
});

describe('coexistence with the district and lens URL (AUD-164)', () => {
  it('keeps the URL changed inside Layers after × closes it', () => {
    const t = setup('/?lens=food');
    t.sync('layers');
    t.browser.history.replaceState(t.browser.history.state, '', '/?lens=food&g=cafe');
    t.sync();
    assert.equal(t.userBack(), true);
    assert.equal(t.browser.url(), '/?lens=food');
    settleHistoryAfterOverlayPop(t.overlays, {
      history: t.browser.history,
      url: '/?lens=food&g=cafe',
      hasSelection: false,
      urlHadSelection: false,
    });
    assert.equal(t.browser.url(), '/?lens=food&g=cafe');
    assert.equal(t.browser.depth(), 0);
  });

  it('turns the overlay entry into the panel entry when a selection opens over it', () => {
    const t = setup();
    t.sync('ora');
    pushPanelEntry(t.overlays, t.browser.history, '/?d=dhaka');
    assert.equal(t.browser.depth(), 1);
    assert.deepEqual(t.browser.history.state, { __NA: true, abNav: 'panel' });
    t.sync();
    assert.equal(t.browser.pending(), 0);
  });

  it('pushes a panel entry as before when no overlay entry is current', () => {
    const t = setup();
    pushPanelEntry(t.overlays, t.browser.history, '/?d=dhaka');
    assert.equal(t.browser.depth(), 1);
  });

  it('does not copy the panel marker onto an overlay entry', () => {
    const t = setup();
    pushPanelEntry(t.overlays, t.browser.history, '/?d=dhaka');
    t.sync('ora');
    assert.equal(t.browser.history.state?.abNav, undefined);
    t.userBack();
    assert.equal(t.browser.history.state?.abNav, 'panel');
    assert.equal(t.browser.url(), '/?d=dhaka');
  });

  it('drops a panel entry whose panel was closed while the overlay was up', () => {
    const t = setup();
    pushPanelEntry(t.overlays, t.browser.history, '/?d=dhaka');
    t.sync('layers');
    t.sync();
    t.userBack();
    settleHistoryAfterOverlayPop(t.overlays, {
      history: t.browser.history,
      url: '/',
      hasSelection: false,
      urlHadSelection: true,
    });
    assert.equal(t.browser.pending(), 1);
    assert.equal(t.userBack(), true);
    assert.equal(t.browser.depth(), 0);
  });

  it('gives a selection still open its own entry when it lost it', () => {
    const t = setup();
    t.sync('ora');
    t.userBack();
    settleHistoryAfterOverlayPop(t.overlays, {
      history: t.browser.history,
      url: '/?d=dhaka',
      hasSelection: true,
      urlHadSelection: false,
    });
    assert.equal(t.browser.depth(), 1);
    assert.equal(t.browser.history.state?.abNav, 'panel');
  });

  it('pushes one entry for developing menu and closes only developing on Back', () => {
    const t = setup();
    t.sync('developing');
    t.sync('developing');
    assert.equal(t.browser.depth(), 1);
    assert.equal(t.browser.history.state?.abOverlay, 'developing');
    assert.equal(t.userBack(), true);
    assert.deepEqual(t.closed, ['developing']);
    assert.equal(t.browser.depth(), 0);
  });
});
