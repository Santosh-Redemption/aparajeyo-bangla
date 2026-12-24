import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hasGeolocationGrant } from '@/lib/geolocationConsent';

const permissions = (state: string) => ({
  query: async (d: { name: string }) => {
    assert.equal(d.name, 'geolocation');
    return { state } as PermissionStatus;
  },
});

describe('no location prompt on first load (AUD-033)', () => {
  it('allows locating only when permission is already granted', async () => {
    assert.equal(await hasGeolocationGrant(permissions('granted')), true);
    assert.equal(await hasGeolocationGrant(permissions('prompt')), false);
    assert.equal(await hasGeolocationGrant(permissions('denied')), false);
  });

  it('never prompts where the Permissions API is missing or throws', async () => {
    assert.equal(await hasGeolocationGrant(undefined), false);
    const broken = {
      query: async () => {
        throw new TypeError('unsupported');
      },
    };
    assert.equal(await hasGeolocationGrant(broken), false);
  });
});
