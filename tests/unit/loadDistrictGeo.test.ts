import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDistrictGeoLoader, DISTRICT_GEO_URL } from '../../src/lib/loadDistrictGeo';

const collection = { type: 'FeatureCollection', features: [] };
const ok = () => Promise.resolve(new Response(JSON.stringify(collection)));

/** A fetch that fails `failures` times before it answers, and records what it was asked. */
function flakyFetch(failures: number) {
  const urls: string[] = [];
  const fetchImpl = (url: string) => {
    urls.push(url);
    return urls.length <= failures ? Promise.resolve(new Response('', { status: 503 })) : ok();
  };
  return { urls, fetchImpl };
}

describe('shared district boundary loader (AUD-006, AUD-005)', () => {
  it('asks once for any number of callers, in flight and afterwards', async () => {
    const { urls, fetchImpl } = flakyFetch(0);
    const load = createDistrictGeoLoader({ fetchImpl });

    const [a, b] = await Promise.all([load(), load()]);
    const c = await load();

    assert.deepEqual(urls, [DISTRICT_GEO_URL]);
    assert.equal(a, b);
    assert.equal(a, c);
  });

  it('retries twice, after 1s and then 3s', async () => {
    const { urls, fetchImpl } = flakyFetch(2);
    const waits: number[] = [];
    const load = createDistrictGeoLoader({ fetchImpl, wait: async (ms) => void waits.push(ms) });

    assert.deepEqual(await load(), collection);
    assert.equal(urls.length, 3);
    assert.deepEqual(waits, [1000, 3000]);
  });

  it('gives up after the third failure and starts afresh on the next call', async () => {
    const { urls, fetchImpl } = flakyFetch(3);
    const load = createDistrictGeoLoader({ fetchImpl, wait: async () => {} });

    await assert.rejects(load());
    assert.equal(urls.length, 3);

    assert.deepEqual(await load(), collection);
    assert.equal(urls.length, 4);
  });

  it('treats a body that is not a feature collection as a failure', async () => {
    let calls = 0;
    const load = createDistrictGeoLoader({
      fetchImpl: () => (++calls === 1 ? Promise.resolve(new Response('{}')) : ok()),
      wait: async () => {},
    });

    assert.deepEqual(await load(), collection);
    assert.equal(calls, 2);
  });
});
