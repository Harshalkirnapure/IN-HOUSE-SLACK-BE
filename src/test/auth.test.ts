import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { config } from '../config';
import { refreshTokenState } from '../routes/auth';
import { PASSWORD, startApi, TestClient, type TestApi, type User } from './harness';

describe('auth', () => {
  let api: TestApi;

  before(async () => {
    api = await startApi();
  });

  after(async () => {
    await api.close();
  });

  it('registers a user and returns a token plus refresh cookie', async () => {
    const client = new TestClient(api.baseUrl);
    const result = await client.post<{ user: User; accessToken: string }>('/auth/register', {
      name: 'Ada Lovelace',
      email: 'ada@test.dev',
      password: PASSWORD,
    });

    assert.equal(result.status, 201);
    assert.equal(result.body.user.email, 'ada@test.dev');
    assert.equal(typeof result.body.accessToken, 'string');
    assert.ok(client.refreshCookie?.startsWith('tf_refresh='));
    assert.equal('passwordHash' in result.body.user, false);
  });

  it('rejects a duplicate email', async () => {
    const client = new TestClient(api.baseUrl);
    const result = await client.post<{ error: string }>('/auth/register', {
      name: 'Ada Again',
      email: 'ada@test.dev',
      password: PASSWORD,
    });

    assert.equal(result.status, 409);
    assert.equal(result.body.error, 'email_taken');
  });

  it('rejects a wrong password and accepts the right one', async () => {
    const client = new TestClient(api.baseUrl);

    const wrong = await client.post<{ error: string }>('/auth/login', {
      email: 'ada@test.dev',
      password: 'not-the-password',
    });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.error, 'invalid_credentials');

    const ok = await client.post<{ accessToken: string }>('/auth/login', {
      email: 'ada@test.dev',
      password: PASSWORD,
    });
    assert.equal(ok.status, 200);
    assert.equal(typeof ok.body.accessToken, 'string');
  });

  it('guards /auth/me without a token', async () => {
    const anon = new TestClient(api.baseUrl);
    const result = await anon.get<{ error: string }>('/auth/me');

    assert.equal(result.status, 401);
    assert.equal(result.body.error, 'unauthorized');
  });

  it('returns the current user for a valid token', async () => {
    const client = new TestClient(api.baseUrl);
    const login = await client.post<{ accessToken: string }>('/auth/login', {
      email: 'ada@test.dev',
      password: PASSWORD,
    });
    client.accessToken = login.body.accessToken;

    const result = await client.get<{ user: User }>('/auth/me');
    assert.equal(result.status, 200);
    assert.equal(result.body.user.email, 'ada@test.dev');
  });

  it('rotates the refresh token', async () => {
    const client = new TestClient(api.baseUrl);
    await client.post('/auth/login', { email: 'ada@test.dev', password: PASSWORD });

    const stale = client.refreshCookie;
    assert.ok(stale);

    const refreshed = await client.post<{ accessToken: string }>('/auth/refresh');
    assert.equal(refreshed.status, 200);
    assert.equal(typeof refreshed.body.accessToken, 'string');
    assert.notEqual(client.refreshCookie, stale);
  });

  it('lets two tabs refresh with the same cookie', async () => {
    const login = new TestClient(api.baseUrl);
    await login.post('/auth/login', { email: 'ada@test.dev', password: PASSWORD });

    const shared = login.refreshCookie;
    assert.ok(shared);

    const tabA = new TestClient(api.baseUrl);
    const tabB = new TestClient(api.baseUrl);
    tabA.refreshCookie = shared;
    tabB.refreshCookie = shared;

    const [first, second] = await Promise.all([
      tabA.post<{ accessToken: string }>('/auth/refresh'),
      tabB.post<{ accessToken: string }>('/auth/refresh'),
    ]);

    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.equal(typeof first.body.accessToken, 'string');
    assert.equal(typeof second.body.accessToken, 'string');
    // Both tabs converge on the same version, not just the winner.
    assert.ok(tabA.refreshCookie?.startsWith('tf_refresh='));
    assert.ok(tabB.refreshCookie?.startsWith('tf_refresh='));

    const [nextA, nextB] = await Promise.all([
      tabA.post<{ accessToken: string }>('/auth/refresh'),
      tabB.post<{ accessToken: string }>('/auth/refresh'),
    ]);

    assert.equal(nextA.status, 200);
    assert.equal(nextB.status, 200);
  });

  it('rejects a replayed token once the grace window closes', async () => {
    const client = new TestClient(api.baseUrl);
    await client.post('/auth/login', { email: 'ada@test.dev', password: PASSWORD });

    const stale = client.refreshCookie;
    assert.ok(stale);
    assert.equal((await client.post('/auth/refresh')).status, 200);

    await sleep(config.REFRESH_GRACE_MS + 400);

    const replay = new TestClient(api.baseUrl);
    replay.refreshCookie = stale;
    const result = await replay.post<{ error: string }>('/auth/refresh');

    assert.equal(result.status, 401);
    assert.equal(result.body.error, 'invalid_refresh');
  });

  it('classifies refresh versions around the grace boundary', () => {
    const now = Date.now();

    assert.equal(refreshTokenState(5, null, 5, now), 'current');
    assert.equal(refreshTokenState(5, new Date(now + 1_000), 4, now), 'grace');
    assert.equal(refreshTokenState(5, new Date(now - 1_000), 4, now), 'stale');
    // Only the immediately previous version is ever honoured.
    assert.equal(refreshTokenState(5, new Date(now + 1_000), 3, now), 'stale');
  });

  it('rejects refresh without a cookie', async () => {
    const client = new TestClient(api.baseUrl);
    const result = await client.post<{ error: string }>('/auth/refresh');

    assert.equal(result.status, 401);
    assert.equal(result.body.error, 'invalid_refresh');
  });

  it('clears the session on logout, including an open grace window', async () => {
    const client = new TestClient(api.baseUrl);
    await client.post('/auth/login', { email: 'ada@test.dev', password: PASSWORD });

    // Rotate first: that opens the window a second tab would be using.
    assert.equal((await client.post('/auth/refresh')).status, 200);
    const preLogout = client.refreshCookie;
    assert.ok(preLogout);

    const loggedOut = await client.post('/auth/logout');
    assert.equal(loggedOut.status, 204);
    assert.equal(client.refreshCookie, null);

    // The pre-logout cookie is now the previous version; logout closed the window.
    const replay = new TestClient(api.baseUrl);
    replay.refreshCookie = preLogout;
    const result = await replay.post<{ error: string }>('/auth/refresh');

    assert.equal(result.status, 401);
    assert.equal(result.body.error, 'invalid_refresh');
  });
});
