import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseEnvUiVersion,
  parseMapUiVersion,
  resolveMapUiVersion,
} from '../../src/hooks/useMapUiVersion';
import {
  computeV2MapPadding,
  computeV2PanelInsets,
} from '../../src/lib/mapPadding';

describe('Map UI version flag resolution (Chunk 7 / Chunk 15 cutover)', () => {
  it('defaults to v2 when URL, sessionStorage, and env are unset, while supporting v1 rollback', () => {
    assert.equal(resolveMapUiVersion({}), 'v2');
    assert.equal(parseEnvUiVersion(undefined), 'v2');
    assert.equal(parseEnvUiVersion('0'), 'v1');
    assert.equal(parseEnvUiVersion('false'), 'v1');
    assert.equal(parseEnvUiVersion('1'), 'v2');
    assert.equal(parseEnvUiVersion('true'), 'v2');
    assert.equal(parseEnvUiVersion('v2'), 'v2');
  });

  it('follows strict precedence: URL ?ui= > sessionStorage > env > v2', () => {
    // Env enables rollback to v1
    assert.equal(resolveMapUiVersion({ envValue: '0' }), 'v1');

    // sessionStorage overrides env
    assert.equal(
      resolveMapUiVersion({ stored: 'v1', envValue: '1' }),
      'v1'
    );
    assert.equal(
      resolveMapUiVersion({ stored: 'v2', envValue: '0' }),
      'v2'
    );

    // URL overrides both sessionStorage and env
    assert.equal(
      resolveMapUiVersion({ search: '?ui=v2', stored: 'v1', envValue: '0' }),
      'v2'
    );
    assert.equal(
      resolveMapUiVersion({
        search: '?overlay=food&ui=v1&district=BD3026',
        stored: 'v2',
        envValue: '1',
      }),
      'v1'
    );
  });

  it('ignores unknown ?ui values and falls back cleanly', () => {
    assert.equal(parseMapUiVersion('v99'), null);
    assert.equal(
      resolveMapUiVersion({ search: '?ui=beta', stored: 'v2', envValue: '0' }),
      'v2'
    );
    assert.equal(
      resolveMapUiVersion({ search: '?ui=beta', stored: 'invalid', envValue: '1' }),
      'v2'
    );
    assert.equal(
      resolveMapUiVersion({ search: '?ui=beta', stored: 'invalid', envValue: '0' }),
      'v1'
    );
  });
});

describe('Map UI v2 panel insets and map padding (Chunk 7)', () => {
  it('returns zero insets when panel is closed', () => {
    const insets = computeV2PanelInsets({
      panelOpen: false,
      viewportWidth: 1440,
      viewportHeight: 900,
      detent: 'half',
    });
    assert.equal(insets.panelInsetLeftPx, 0);
    assert.equal(insets.panelInsetLeftCss, '0px');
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
    assert.equal(desktop.panelInsetLeftPx, 416);
    assert.equal(desktop.panelInsetLeftCss, '416px');
    assert.equal(desktop.sheetInsetBottomPx, 0);

    const tablet = computeV2PanelInsets({
      panelOpen: true,
      viewportWidth: 768,
      viewportHeight: 1024,
      detent: 'half',
    });
    assert.equal(tablet.panelInsetLeftPx, 376);
    assert.equal(tablet.panelInsetLeftCss, '376px');

    const padDesktop = computeV2MapPadding({
      panelOpen: true,
      viewportWidth: 1440,
      viewportHeight: 900,
      detent: 'half',
    });
    assert.ok((padDesktop.left ?? 0) >= 416);
  });

  it('uses dvh sheet detents on <768px and caps full at half when height < 500px', () => {
    const peek = computeV2PanelInsets({
      panelOpen: true,
      viewportWidth: 375,
      viewportHeight: 812,
      detent: 'peek',
    });
    assert.equal(peek.sheetInsetBottomCss, '30dvh');
    assert.equal(peek.panelInsetLeftPx, 0);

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
