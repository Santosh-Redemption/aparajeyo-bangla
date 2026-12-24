import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeV2MapPadding,
  computeV2PanelInsets,
  followMapPadding,
  resolveV2PanelCamera,
  type PaddingMap,
  type V2PanelCameraState,
} from '../../src/lib/mapPadding';

describe('Map panel insets and map padding', () => {
  it('returns zero insets when panel is closed', () => {
    const insets = computeV2PanelInsets({
      panelOpen: false,
      viewportWidth: 1440,
      viewportHeight: 900,
      detent: 'half',
    });
    assert.equal(insets.panelInsetRightPx, 0);
    assert.equal(insets.panelInsetRightCss, '0px');
    assert.equal(insets.sheetInsetBottomPx, 0);
    assert.equal(insets.sheetInsetBottomCss, '0px');
  });

  it('uses 400px panel width at >=1024px and 360px at 768-1023px', () => {
    const desktop = computeV2PanelInsets({
      panelOpen: true,
      viewportWidth: 1440,
      viewportHeight: 900,
      detent: 'half',
    });
    assert.equal(desktop.panelInsetRightPx, 416);
    assert.equal(desktop.panelInsetRightCss, '416px');
    assert.equal(desktop.sheetInsetBottomPx, 0);

    const tablet = computeV2PanelInsets({
      panelOpen: true,
      viewportWidth: 768,
      viewportHeight: 1024,
      detent: 'half',
    });
    assert.equal(tablet.panelInsetRightPx, 376);
    assert.equal(tablet.panelInsetRightCss, '376px');

    const padDesktop = computeV2MapPadding({
      panelOpen: true,
      viewportWidth: 1440,
      viewportHeight: 900,
      detent: 'half',
    });
    assert.ok((padDesktop.right ?? 0) >= 416);
  });

  it('uses dvh sheet detents on <768px, full included on short screens', () => {
    const peek = computeV2PanelInsets({
      panelOpen: true,
      viewportWidth: 375,
      viewportHeight: 812,
      detent: 'peek',
    });
    assert.equal(peek.sheetInsetBottomCss, '30dvh');
    assert.equal(peek.panelInsetRightPx, 0);

    const full = computeV2PanelInsets({
      panelOpen: true,
      viewportWidth: 375,
      viewportHeight: 812,
      detent: 'full',
    });
    assert.equal(full.sheetInsetBottomCss, '92dvh');

    const shortFull = computeV2PanelInsets({
      panelOpen: true,
      viewportWidth: 375,
      viewportHeight: 460,
      detent: 'full',
    });
    assert.equal(shortFull.sheetInsetBottomCss, '92dvh');

    const padMobile = computeV2MapPadding({
      panelOpen: true,
      viewportWidth: 375,
      viewportHeight: 812,
      detent: 'full',
    });
    assert.ok((padMobile.bottom ?? 0) <= Math.floor(812 * 0.65));
  });

  it('marks a food or travel place as the sheet on show, unless a story covers it', () => {
    const none: V2PanelCameraState = {
      panel: { open: false, detent: 'peek', minimized: false },
      selectedDistrictCode: null,
      selectedFoodPinId: null,
      selectedTravelPinId: null,
      selectedNewsPinId: null,
      selectedAlertId: null,
      activeDevelopingEventId: null,
    };
    const placeOpen = (patch: Partial<V2PanelCameraState>) =>
      resolveV2PanelCamera({ ...none, ...patch }).placeOpen;
    assert.equal(placeOpen({ selectedFoodPinId: 'f1' }), true);
    assert.equal(placeOpen({ selectedTravelPinId: 't1' }), true);
    assert.equal(placeOpen({ selectedFoodPinId: 'f1', selectedAlertId: 'a1' }), false);
    assert.equal(placeOpen({}), false);
  });

  it('pads News, Alert, and Developing Event sheets by state.panel.detent on mobile', () => {
    const phone = { viewportWidth: 390, viewportHeight: 844 };
    const closed: V2PanelCameraState = {
      panel: { open: false, detent: 'peek', minimized: false },
      selectedDistrictCode: null,
      selectedFoodPinId: null,
      selectedTravelPinId: null,
      selectedNewsPinId: null,
      selectedAlertId: null,
      activeDevelopingEventId: null,
    };

    const selections: Array<Partial<V2PanelCameraState>> = [
      { selectedNewsPinId: 'n1' },
      { selectedAlertId: 'a1' },
      { activeDevelopingEventId: 'e1' },
    ];

    for (const sel of selections) {
      const peekCam = resolveV2PanelCamera({
        ...closed,
        ...sel,
        panel: { open: false, detent: 'peek', minimized: false },
      });
      assert.equal(
        computeV2MapPadding({ ...phone, ...peekCam }).bottom,
        Math.round(844 * 0.3) + 16
      );

      const halfCam = resolveV2PanelCamera({
        ...closed,
        ...sel,
        panel: { open: false, detent: 'half', minimized: false },
      });
      assert.equal(
        computeV2MapPadding({ ...phone, ...halfCam }).bottom,
        Math.round(844 * 0.5) + 16
      );

      const fullCam = resolveV2PanelCamera({
        ...closed,
        ...sel,
        panel: { open: false, detent: 'full', minimized: false },
      });
      assert.equal(
        computeV2MapPadding({ ...phone, ...fullCam }).bottom,
        Math.floor(844 * 0.65)
      );
    }
  });

  it('leaves the desktop and the closed phone map padding intact', () => {
    const phone = { viewportWidth: 390, viewportHeight: 844 };
    assert.deepEqual(computeV2MapPadding({ ...phone, panelOpen: false, detent: 'peek' }), {
      top: 72,
      bottom: 84,
      left: 24,
      right: 68,
    });
    const desktop = { viewportWidth: 1440, viewportHeight: 900, panelOpen: true, detent: 'full' } as const;
    assert.deepEqual(computeV2MapPadding(desktop), {
      top: 76,
      bottom: 76,
      left: 40,
      right: 440,
    });
  });
});

describe('Phone sheet detent padding', () => {
  const phone = { panelOpen: true, viewportWidth: 390, viewportHeight: 844 } as const;

  it('pads the district peek by its fixed height, a place peek by its floored 30dvh, other peeks by 30dvh, half by 50dvh', () => {
    const district = { ...phone, detent: 'peek', districtOpen: true } as const;
    assert.equal(computeV2PanelInsets(district).sheetInsetBottomCss, '132px');
    assert.equal(computeV2MapPadding(district).bottom, 148);
    assert.equal(computeV2PanelInsets({ ...phone, detent: 'peek' }).sheetInsetBottomCss, '30dvh');
    const place = { ...phone, detent: 'peek', placeOpen: true } as const;
    assert.equal(computeV2PanelInsets(place).sheetInsetBottomCss, 'max(30dvh, min(284px, 45dvh))');
    assert.equal(computeV2MapPadding(place).bottom, 300);
    assert.equal(computeV2MapPadding({ ...phone, detent: 'half' }).bottom, 438);
  });

  it('keeps a pin clear of the minimized strip', () => {
    const { bottom = 0 } = computeV2MapPadding({ ...phone, panelOpen: false, detent: 'peek' });
    assert.ok(bottom >= 70 + 14);
  });
});

describe('resolveV2PanelCamera', () => {
  const closed: V2PanelCameraState = {
    panel: { open: false, detent: 'peek', minimized: false },
    selectedDistrictCode: null,
    selectedFoodPinId: null,
    selectedTravelPinId: null,
    selectedNewsPinId: null,
    selectedAlertId: null,
    activeDevelopingEventId: null,
  };
  const district: V2PanelCameraState = {
    ...closed,
    panel: { open: true, detent: 'half', minimized: false },
    selectedDistrictCode: 'dhaka',
  };

  it('treats a minimized district panel as uncovered, but still open', () => {
    assert.deepEqual(resolveV2PanelCamera(closed), {
      districtOpen: false,
      placeOpen: false,
      panelOpen: false,
      detent: 'peek',
    });
    assert.deepEqual(resolveV2PanelCamera(district), {
      districtOpen: true,
      placeOpen: false,
      panelOpen: true,
      detent: 'half',
    });
    assert.deepEqual(
      resolveV2PanelCamera({ ...district, panel: { ...district.panel, minimized: true } }),
      { districtOpen: true, placeOpen: false, panelOpen: false, detent: 'half' }
    );
  });

  it('gives a place, news, alert, or developing event sheet over a selected district the camera using state.panel.detent', () => {
    assert.deepEqual(resolveV2PanelCamera({ ...district, selectedFoodPinId: 'p1' }), {
      districtOpen: false,
      placeOpen: true,
      panelOpen: true,
      detent: 'half',
    });
    assert.deepEqual(resolveV2PanelCamera({ ...district, selectedTravelPinId: 't1' }), {
      districtOpen: false,
      placeOpen: true,
      panelOpen: true,
      detent: 'half',
    });
    assert.deepEqual(resolveV2PanelCamera({ ...district, selectedNewsPinId: 'n1' }), {
      districtOpen: false,
      placeOpen: false,
      panelOpen: true,
      detent: 'half',
    });
    assert.deepEqual(resolveV2PanelCamera({ ...closed, selectedAlertId: 'a1' }), {
      districtOpen: false,
      placeOpen: false,
      panelOpen: true,
      detent: 'peek',
    });
    assert.deepEqual(
      resolveV2PanelCamera({
        ...closed,
        activeDevelopingEventId: 'e1',
        panel: { open: false, detent: 'full', minimized: false },
      }),
      {
        districtOpen: false,
        placeOpen: false,
        panelOpen: true,
        detent: 'full',
      }
    );
  });
});

describe('followMapPadding', () => {
  const closedPadding = { top: 76, bottom: 76, left: 40, right: 76 };
  const openPadding = { ...closedPadding, right: 440 };
  const opts = { animate: false, reducedMotion: false };

  let frames: Array<() => void> = [];
  const realRaf = globalThis.requestAnimationFrame;
  const realCancel = globalThis.cancelAnimationFrame;

  beforeEach(() => {
    frames = [];
    globalThis.requestAnimationFrame = (cb) => frames.push(() => cb(0));
    globalThis.cancelAnimationFrame = (id) => {
      frames[id - 1] = () => {};
    };
  });
  afterEach(() => {
    globalThis.requestAnimationFrame = realRaf;
    globalThis.cancelAnimationFrame = realCancel;
  });

  function fakeMap(padding = closedPadding, moving = false) {
    const listeners = new Set<() => void>();
    const state = { padding, moving, calls: [] as string[] };
    const map: PaddingMap = {
      isMoving: () => state.moving,
      getPadding: () => state.padding,
      setPadding: () => state.calls.push('setPadding'),
      easeTo: () => state.calls.push('easeTo'),
      on: (_type, fn) => listeners.add(fn),
      off: (_type, fn) => listeners.delete(fn),
    };
    const endMove = () => {
      state.moving = false;
      listeners.forEach((fn) => fn());
    };
    const runFrames = () => frames.splice(0).forEach((fn) => fn());
    return { map, state, listeners, endMove, runFrames };
  }

  it('sets padding at once when the map is still, and eases on close', () => {
    const opening = fakeMap();
    followMapPadding(opening.map, openPadding, opts);
    assert.deepEqual(opening.state.calls, ['setPadding']);

    const closing = fakeMap(openPadding);
    followMapPadding(closing.map, closedPadding, { ...opts, animate: true });
    assert.deepEqual(closing.state.calls, ['easeTo']);

    const reduced = fakeMap(openPadding);
    followMapPadding(reduced.map, closedPadding, { animate: true, reducedMotion: true });
    assert.deepEqual(reduced.state.calls, ['setPadding']);
  });

  it('never touches a running fly or fit, and adds nothing when it lands on the same padding', () => {
    const { map, state, endMove, runFrames } = fakeMap(closedPadding, true);
    followMapPadding(map, openPadding, opts);
    assert.deepEqual(state.calls, []);

    state.padding = openPadding;
    endMove();
    runFrames();
    assert.deepEqual(state.calls, []);
  });

  it('corrects the padding after a move that ended without it', () => {
    const { map, state, endMove, runFrames } = fakeMap(closedPadding, true);
    followMapPadding(map, openPadding, opts);
    endMove();
    assert.deepEqual(state.calls, []);
    runFrames();
    assert.deepEqual(state.calls, ['easeTo']);
  });

  it('leaves the new move alone when one move replaces another', () => {
    const { map, state, endMove, runFrames } = fakeMap(closedPadding, true);
    followMapPadding(map, openPadding, opts);
    endMove();
    state.moving = true;
    runFrames();
    assert.deepEqual(state.calls, []);
  });

  it('stops following after cleanup', () => {
    const { map, state, listeners, endMove, runFrames } = fakeMap(closedPadding, true);
    const stop = followMapPadding(map, openPadding, opts);
    endMove();
    stop();
    runFrames();
    assert.equal(listeners.size, 0);
    assert.deepEqual(state.calls, []);
  });
});
