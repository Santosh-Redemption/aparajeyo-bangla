import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WeatherUnavailable } from '@/components/drawer/WeatherTab';
import { isWeatherForecastUnavailable } from '@/lib/weatherUi';
import { getWeatherService } from '@/services/weatherClient';
import { useMapStore } from '@/store/useMapStore';

const env = process.env as Record<string, string | undefined>;
const KEYS = ['NODE_ENV', 'NEXT_PUBLIC_WEATHER_API_BASE_URL'] as const;
const saved: Record<string, string | undefined> = {};
const realFetch = globalThis.fetch;
const realWarn = console.warn;

beforeEach(() => {
  for (const key of KEYS) saved[key] = env[key];
  delete env.NEXT_PUBLIC_WEATHER_API_BASE_URL;
  globalThis.fetch = (async () => {
    throw new TypeError('connect ECONNREFUSED');
  }) as unknown as typeof fetch;
  console.warn = () => {};
});

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete env[key];
    else env[key] = saved[key];
  }
  globalThis.fetch = realFetch;
  console.warn = realWarn;
});

describe('no invented weather in production (AUD-114)', () => {
  it('rejects instead of mocking when the API is not configured', async () => {
    env.NODE_ENV = 'production';
    const service = getWeatherService();
    await assert.rejects(service.getWeatherOverlay(), { code: 'UPSTREAM_UNAVAILABLE' });
    await assert.rejects(service.getDistrictWeather('BD3026'), { code: 'UPSTREAM_UNAVAILABLE' });
    assert.notEqual(service.getSource(), 'mock');
  });

  it('rejects instead of mocking when the API is unreachable and nothing is cached', async () => {
    env.NODE_ENV = 'production';
    env.NEXT_PUBLIC_WEATHER_API_BASE_URL = 'http://weather-down.invalid';
    const service = getWeatherService();
    await assert.rejects(service.getWeatherOverlay());
    await assert.rejects(service.getDistrictWeather('BD3026'));
    assert.notEqual(service.getSource(), 'mock');
  });

  it('keeps the sample forecast outside production', async () => {
    env.NODE_ENV = 'development';
    const overlay = await getWeatherService().getWeatherOverlay();
    assert.equal(overlay.districts.length, 64);
    assert.equal(getWeatherService().getSource(), 'mock');
  });

  it('calls the forecast unavailable only when a load failed and there is no data', () => {
    const failed = { loading: false, error: 'down' };
    assert.equal(isWeatherForecastUnavailable(null, failed), true);
    assert.equal(isWeatherForecastUnavailable(null, { loading: true, error: null }), false);
    assert.equal(isWeatherForecastUnavailable(null, { loading: false, error: null }), false);
    assert.equal(isWeatherForecastUnavailable({}, failed), false);
  });

  it('lets the reader ask for another load', () => {
    const before = useMapStore.getState().weatherReloadSeq;
    useMapStore.getState().retryWeather();
    assert.equal(useMapStore.getState().weatherReloadSeq, before + 1);
  });

  for (const [language, bmd, retry] of [
    ['en', 'Bangladesh Meteorological Department (BMD)', 'Retry'],
    ['bn', 'বাংলাদেশ আবহাওয়া অধিদপ্তর (বিএমডি)', 'আবার চেষ্টা করুন'],
  ] as const) {
    it(`shows a number-free unavailable card with BMD and Retry (${language})`, () => {
      const html = renderToStaticMarkup(
        createElement(WeatherUnavailable, { language, onRetry: () => {} })
      );
      assert.ok(html.includes(bmd));
      assert.ok(html.includes(retry));
      assert.doesNotMatch(html.replace(/<[^>]*>/g, ' '), /[0-9০-৯]/);
    });
  }
});
