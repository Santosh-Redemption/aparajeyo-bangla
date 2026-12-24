import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MAP_THEME_COLOR, syncThemeColorMeta } from '@/lib/themeColor';

describe('browser chrome follows the app theme (AUD-184)', () => {
  it('rewrites every theme-color tag, whatever the OS scheme', () => {
    const metas = [{ content: '' }, { content: '' }].map((meta) => ({
      ...meta,
      setAttribute(name: string, value: string) {
        if (name === 'content') this.content = value;
      },
    }));
    const doc = {
      querySelectorAll: (selector: string) => {
        assert.equal(selector, 'meta[name="theme-color"]');
        return metas;
      },
    } as unknown as Document;

    syncThemeColorMeta('dark', doc);
    assert.deepEqual(metas.map((m) => m.content), [MAP_THEME_COLOR.dark, MAP_THEME_COLOR.dark]);
    syncThemeColorMeta('light', doc);
    assert.deepEqual(metas.map((m) => m.content), [MAP_THEME_COLOR.light, MAP_THEME_COLOR.light]);
    assert.notEqual(MAP_THEME_COLOR.light, MAP_THEME_COLOR.dark);
  });
});
