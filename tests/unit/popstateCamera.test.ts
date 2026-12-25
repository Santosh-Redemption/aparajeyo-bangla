import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  POPSTATE_CAMERA_DURATION_MS,
  POPSTATE_CAMERA_MOVE,
  resolvePopstateRestoreCamera,
  restoreCameraOnPopstate,
} from '../../src/lib/moveCamera';
import { computeV2MapPadding, type V2PanelCameraState } from '../../src/lib/mapPadding';
import { applyParsedV2UrlToStore, getV2TrackedCamera, setV2TrackedCamera } from '../../src/lib/mapHistory';
import { parseV2UrlState, type UrlCameraState } from '../../src/lib/mapUrlState';

function withReducedMotion(matches: boolean, run: () => void) {
  const g = globalThis as { window?: unknown };
  const previous = g.window;
  g.window = {
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({ matches }),
  };
  try {
    run();
  } finally {
    g.window = previous;
  }
}

function recordMap(initialZoom = 12) {
  const calls: { method: string; args: unknown[] }[] = [];
  return {
    calls,
    map: {
      getZoom: () => initialZoom,
      getContainer: () => ({ clientWidth: 1280, clientHeight: 800 }),
      jumpTo: (...args: unknown[]) => calls.push({ method: 'jumpTo', args }),
      flyTo: (...args: unknown[]) => calls.push({ method: 'flyTo', args }),
    },
  };
}

const CLOSED_STATE: V2PanelCameraState = {
  panel: { open: false, detent: 'peek' },
  selectedDistrictCode: null,
  selectedFoodPinId: null,
  selectedTravelPinId: null,
  selectedNewsPinId: null,
  selectedAlertId: null,
  activeDevelopingEventId: null,
};

const OPEN_PANEL_STATE: V2PanelCameraState = {
  ...CLOSED_STATE,
  panel: { open: true, detent: 'peek' },
  selectedDistrictCode: 'dhaka',
};

describe('resolvePopstateRestoreCamera', () => {
  const parsed: UrlCameraState = { center: [90.4, 23.8], zoom: 8.5 };
  const preSelection: UrlCameraState = { center: [90.3, 23.7], zoom: 6.5 };

  it('prefers parsedCamera when both parsedCamera and preSelectionCamera exist', () => {
    assert.deepEqual(resolvePopstateRestoreCamera(parsed, preSelection, false), parsed);
    assert.deepEqual(resolvePopstateRestoreCamera(parsed, preSelection, true), parsed);
  });

  it('falls back to preSelectionCamera when parsedCamera is null and selection is closed', () => {
    assert.deepEqual(resolvePopstateRestoreCamera(null, preSelection, false), preSelection);
  });

  it('returns null when parsedCamera is null and a selection is open', () => {
    assert.equal(resolvePopstateRestoreCamera(null, preSelection, true), null);
  });

  it('returns null when both cameras are null', () => {
    assert.equal(resolvePopstateRestoreCamera(null, null, false), null);
    assert.equal(resolvePopstateRestoreCamera(null, null, true), null);
  });
});

describe('restoreCameraOnPopstate', () => {
  const target: UrlCameraState = { center: [90.35, 23.68], zoom: 6.7 };

  it('smoothly flies with closed-panel padding when reduced motion is off', () => {
    const { map, calls } = recordMap(12);
    const expectedPadding = computeV2MapPadding({
      panelOpen: false,
      detent: 'peek',
      districtOpen: false,
      placeOpen: false,
      viewportWidth: 1280,
      viewportHeight: 800,
    });

    withReducedMotion(false, () => {
      restoreCameraOnPopstate(map, target, CLOSED_STATE);
    });

    assert.equal(expectedPadding.right, 76);
    assert.deepEqual(calls, [
      {
        method: 'flyTo',
        args: [
          {
            center: target.center,
            zoom: target.zoom,
            padding: expectedPadding,
            duration: POPSTATE_CAMERA_DURATION_MS,
          },
          POPSTATE_CAMERA_MOVE,
        ],
      },
    ]);
    assert.deepEqual(POPSTATE_CAMERA_MOVE, { popstateRestore: true });
  });

  it('jumps without duration and keeps padding when reduced motion is on', () => {
    const { map, calls } = recordMap(12);
    const expectedPadding = computeV2MapPadding({
      panelOpen: false,
      detent: 'peek',
      districtOpen: false,
      placeOpen: false,
      viewportWidth: 1280,
      viewportHeight: 800,
    });

    withReducedMotion(true, () => {
      restoreCameraOnPopstate(map, target, CLOSED_STATE);
    });

    assert.deepEqual(calls, [
      {
        method: 'jumpTo',
        args: [
          {
            center: target.center,
            zoom: target.zoom,
            padding: expectedPadding,
          },
          POPSTATE_CAMERA_MOVE,
        ],
      },
    ]);
  });

  it('falls back to map.getZoom() when target.zoom is null', () => {
    const { map, calls } = recordMap(9.25);
    withReducedMotion(false, () => {
      restoreCameraOnPopstate(map, { center: [91.87, 24.89], zoom: null }, CLOSED_STATE);
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'flyTo');
    assert.equal((calls[0].args[0] as { zoom: number }).zoom, 9.25);
  });

  it('uses open-panel padding when state has an open selection', () => {
    const { map, calls } = recordMap(10);
    withReducedMotion(false, () => {
      restoreCameraOnPopstate(map, target, OPEN_PANEL_STATE);
    });

    assert.equal(calls.length, 1);
    const padding = (calls[0].args[0] as { padding: { right: number } }).padding;
    assert.ok(padding.right >= 400, `expected right padding >= 400, got ${padding.right}`);
  });

  it('clears lastKnownCamera when applying a URL without camera coords', () => {
    setV2TrackedCamera({ lng: 90.41, lat: 23.81, zoom: 14.5 });
    assert.notEqual(getV2TrackedCamera(), null);

    applyParsedV2UrlToStore(parseV2UrlState('?'));
    assert.equal(getV2TrackedCamera(), null);
  });
});
