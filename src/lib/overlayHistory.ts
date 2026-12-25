import { AB_PANEL_HISTORY_KEY, AB_PANEL_HISTORY_VALUE } from './mapHistory';

/**
 * Phone Back for the layers that are not in the URL: each open one holds a history entry with the
 * same URL, marked `abOverlay`. `useMapUrlSync` owns the only `popstate` listener and asks here
 * first, so a Back meant for an overlay never re-applies an older URL over the live store.
 */

export type MobileOverlay = 'ora' | 'passport' | 'layers' | 'developing';

export const AB_OVERLAY_HISTORY_KEY = 'abOverlay';

export type HistoryLike = Pick<History, 'state' | 'pushState' | 'replaceState' | 'back'>;

function stateOf(history: HistoryLike): Record<string, unknown> {
  const state: unknown = history.state;
  return state && typeof state === 'object' ? (state as Record<string, unknown>) : {};
}

function markerOf(history: HistoryLike): MobileOverlay | null {
  return (stateOf(history)[AB_OVERLAY_HISTORY_KEY] as MobileOverlay | undefined) ?? null;
}

/** The current state with neither marker, keeping whatever else (Next's router data) is there. */
function unmarked(history: HistoryLike): Record<string, unknown> {
  const state = { ...stateOf(history) };
  delete state[AB_OVERLAY_HISTORY_KEY];
  delete state[AB_PANEL_HISTORY_KEY];
  return state;
}

export function createOverlayHistory(getHistory: () => HistoryLike, getUrl: () => string) {
  /** Overlays holding a history entry, oldest first. */
  let stack: MobileOverlay[] = [];
  let open: MobileOverlay[] = [];
  let close: (name: MobileOverlay) => void = () => {};
  /** Our own `history.back()` has not landed. Nothing may be pushed until it does. */
  let backPending = false;

  const goBack = () => {
    backPending = true;
    getHistory().back();
  };

  const entryFor = (name: MobileOverlay) => ({
    ...unmarked(getHistory()),
    [AB_OVERLAY_HISTORY_KEY]: name,
  });

  const reconcile = () => {
    if (backPending) return;
    const history = getHistory();
    const opened = open.filter((name) => !stack.includes(name));

    while (stack.length > 0 && !open.includes(stack[stack.length - 1])) {
      const closed = stack.pop();
      // A selection took the entry over: nothing of ours left to remove
      if (markerOf(history) !== closed) continue;
      const next = opened.shift();
      if (next) {
        history.replaceState(entryFor(next), '', getUrl());
        stack.push(next);
        continue;
      }
      goBack();
      return;
    }

    // One closed from under another leaves a dead entry, skipped when Back reaches it
    stack = stack.filter((name) => open.includes(name));
    for (const name of opened) {
      history.pushState(entryFor(name), '', getUrl());
      stack.push(name);
    }
  };

  return {
    /** Call whenever the set of open overlays changes. */
    sync(nextOpen: readonly MobileOverlay[], onClose: (name: MobileOverlay) => void): void {
      open = [...nextOpen];
      close = onClose;
      // A marker nothing here owns, left by a reload
      if (stack.length === 0 && open.length === 0 && !backPending && markerOf(getHistory())) {
        const state = { ...stateOf(getHistory()) };
        delete state[AB_OVERLAY_HISTORY_KEY];
        getHistory().replaceState(state, '', getUrl());
        return;
      }
      reconcile();
    },

    /** True when the `popstate` was for an overlay: keep the store and leave the camera alone. */
    handlePopstate(): boolean {
      const marker = markerOf(getHistory());
      if (backPending) {
        backPending = false;
        reconcile();
        return true;
      }

      // Everything opened after the entry Back landed on closes
      const keep = marker ? stack.lastIndexOf(marker) + 1 : 0;
      if (stack.length > keep) {
        const closing = stack.splice(keep).reverse();
        open = open.filter((name) => !closing.includes(name));
        closing.forEach(close);
        // It may have landed on the dead entry of an overlay closed from underneath
        if (marker && !stack.includes(marker)) goBack();
        return true;
      }

      // A dead entry, or Forward onto a closed overlay
      if (marker && !stack.includes(marker)) {
        goBack();
        return true;
      }
      return false;
    },

    isBackPending: () => backPending,
    /** Steps back over an entry that no longer stands for anything on screen. */
    discardEntry: goBack,

    reset(): void {
      stack = [];
      open = [];
      backPending = false;
    },
  };
}

export type OverlayHistory = ReturnType<typeof createOverlayHistory>;

export const overlayHistory = createOverlayHistory(
  () => window.history,
  () => `${window.location.pathname}${window.location.search}`
);

/**
 * The entry for a selection opening from closed. Over an overlay (an Ora link, a developing event
 * picked in Layers) it takes that entry, so Back does not have to pass through the closed overlay.
 */
export function pushPanelEntry(
  overlays: OverlayHistory,
  history: HistoryLike,
  url: string
): void {
  const state = { ...unmarked(history), [AB_PANEL_HISTORY_KEY]: AB_PANEL_HISTORY_VALUE };
  if (markerOf(history) && !overlays.isBackPending()) {
    history.replaceState(state, '', url);
  } else {
    history.pushState(state, '', url);
  }
}

/**
 * After an overlay's `popstate`: the entry now current was written before the overlay opened, so
 * bring it up to date with the store (filters changed in Layers, a district opened from Ora).
 */
export function settleHistoryAfterOverlayPop(
  overlays: OverlayHistory,
  {
    history,
    url,
    hasSelection,
    urlHadSelection,
  }: { history: HistoryLike; url: string; hasSelection: boolean; urlHadSelection: boolean }
): void {
  if (overlays.isBackPending()) return;
  const isPanelEntry = stateOf(history)[AB_PANEL_HISTORY_KEY] === AB_PANEL_HISTORY_VALUE;

  if (!hasSelection && isPanelEntry) {
    overlays.discardEntry();
  } else if (hasSelection && !isPanelEntry && !urlHadSelection && !markerOf(history)) {
    pushPanelEntry(overlays, history, url);
  } else {
    history.replaceState(history.state, '', url);
  }
}
