import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { POST } from '@/app/api/docs/auth/route';
import {
  createSessionToken,
  getAdminSessionFromRequest,
  isDocsAuthConfigured,
  verifyAdminCredentials,
  verifySessionToken,
} from '@/features/docs/server/auth';

const KEYS = [
  'NODE_ENV',
  'DOCS_SUPER_ADMIN_KEY',
  'DOCS_ADMIN_KEY',
  'DOCS_SESSION_SECRET',
  'SESSION_SECRET',
] as const;

const env = process.env as Record<string, string | undefined>;
const saved: Record<string, string | undefined> = {};

const CONFIGURED = {
  DOCS_SUPER_ADMIN_KEY: 'unit-test-super',
  DOCS_ADMIN_KEY: 'unit-test-admin',
  DOCS_SESSION_SECRET: 'unit-test-session-secret',
};

const login = (passcode: string) =>
  POST(
    new Request('http://localhost/api/docs/auth', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode }),
    })
  );

beforeEach(() => {
  for (const key of KEYS) {
    saved[key] = env[key];
    delete env[key];
  }
  env.NODE_ENV = 'production';
});

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete env[key];
    else env[key] = saved[key];
  }
});

describe('docs auth in production (AUD-150)', () => {
  it('rejects the old hardcoded passcodes when no secrets are set', () => {
    assert.equal(verifyAdminCredentials('aparajeyo-super-admin'), null);
    assert.equal(verifyAdminCredentials('aparajeyo-admin'), null);
    assert.equal(isDocsAuthConfigured(), false);
  });

  for (const missing of Object.keys(CONFIGURED) as (keyof typeof CONFIGURED)[]) {
    it(`fails closed when only ${missing} is missing`, () => {
      Object.assign(env, CONFIGURED);
      delete env[missing];
      assert.equal(isDocsAuthConfigured(), false);
      assert.equal(verifyAdminCredentials(CONFIGURED.DOCS_SUPER_ADMIN_KEY), null);
    });
  }

  it('treats a blank secret as missing', () => {
    Object.assign(env, CONFIGURED, { DOCS_SESSION_SECRET: '   ' });
    assert.equal(isDocsAuthConfigured(), false);
  });

  it('refuses to sign or accept sessions without a secret', () => {
    Object.assign(env, CONFIGURED);
    const { token } = createSessionToken('Lead', 'super_admin');
    delete env.DOCS_SESSION_SECRET;

    assert.throws(() => createSessionToken('Lead', 'super_admin'));
    assert.equal(verifySessionToken(token), null);
    assert.equal(
      getAdminSessionFromRequest(
        new Request('http://localhost/', { headers: { cookie: `ab_docs_session=${token}` } })
      ),
      null
    );
  });

  it('answers login with a 503 that names no variable or secret', async () => {
    const res = await login('aparajeyo-super-admin');
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('set-cookie'), null);
    const body = await res.text();
    assert.doesNotMatch(body, /DOCS_|SESSION_SECRET|aparajeyo-/);
    assert.ok(JSON.parse(body).error);
  });

  it('signs in normally when every secret is set', async () => {
    Object.assign(env, CONFIGURED);
    const res = await login(CONFIGURED.DOCS_ADMIN_KEY);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('set-cookie') ?? '', /ab_docs_session=/);
    assert.equal((await login('aparajeyo-admin')).status, 401);
  });

  it('keeps accepting SESSION_SECRET as the signing secret', () => {
    Object.assign(env, CONFIGURED);
    delete env.DOCS_SESSION_SECRET;
    env.SESSION_SECRET = 'unit-test-shared-secret';
    assert.equal(isDocsAuthConfigured(), true);
  });
});
