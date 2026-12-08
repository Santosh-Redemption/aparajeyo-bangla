import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeV2MapPadding,
  computeV2PanelInsets,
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

  it('uses dvh sheet detents on <768px and caps full at half when height < 500px', () => {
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
    assert.equal(shortFull.sheetInsetBottomCss, '60dvh');

    const padMobile = computeV2MapPadding({
      panelOpen: true,
      viewportWidth: 375,
      viewportHeight: 812,
      detent: 'full',
    });
    assert.ok((padMobile.bottom ?? 0) <= Math.floor(812 * 0.65));
  });
});
