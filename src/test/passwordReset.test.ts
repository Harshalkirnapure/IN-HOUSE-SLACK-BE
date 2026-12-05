import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { PasswordReset } from '../models/PasswordReset';
import {
  createProject,
  PASSWORD,
  registerUser,
  startApi,
  TestClient,
  type Project,
  type Session,
  type TestApi,
} from './harness';

interface Grant {
  token: string;
  expiresAt: string;
  user: { _id: string; email: string };
}

interface ActivityEntry {
  verb: string;
  target: { type: string; id: string };
}

describe('owner-initiated password reset', () => {
  let api: TestApi;
  let owner: Session;
  let admin: Session;
  let member: Session;
  let outsider: Session;
  let project: Project;

  const invite = async (session: Session, role: 'admin' | 'member') => {
    const result = await owner.client.post<Project>(`/projects/${project._id}/members`, {
      email: session.user.email,
      role,
    });
    assert.equal(result.status, 200, `invite failed: ${JSON.stringify(result.body)}`);
  };

  const issue = (client: Session['client'], userId: string) =>
    client.post<Grant>(`/projects/${project._id}/members/${userId}/reset-password`);

  const redeem = (token: string, password = 'brand-new-pass') =>
    outsider.client.post<unknown>('/auth/reset-password', { token, password });

  const signIn = (email: string, password: string) =>
    new TestClient(api.baseUrl).post<{ accessToken: string }>('/auth/login', { email, password });

  before(async () => {
    api = await startApi();
    owner = await registerUser(api, 'Ada Lovelace', 'reset-owner@test.dev');
    admin = await registerUser(api, 'Grace Hopper', 'reset-admin@test.dev');
    member = await registerUser(api, 'Linus Torvalds', 'reset-member@test.dev');
    outsider = await registerUser(api, 'Barbara Liskov', 'reset-outsider@test.dev');

    project = await createProject(owner.client, 'Reset', 'RST');
    await invite(admin, 'admin');
    await invite(member, 'member');
  });

  after(async () => {
    await api.close();
  });

  it('refuses a non-member, a plain member, and a stranger', async () => {
    const fromOutsider = await issue(outsider.client, member.user._id);
    assert.equal(fromOutsider.status, 403);
    assert.deepEqual(fromOutsider.body, {
      error: 'forbidden',
      message: 'You are not a member of this project',
    } as never);

    const fromMember = await issue(member.client, admin.user._id);
    assert.equal(fromMember.status, 403);

    const fromAdmin = await issue(admin.client, member.user._id);
    assert.equal(fromAdmin.status, 201);
  });

  it('issues a one-time token to an owner, expires it and logs the issue', async () => {
    const result = await issue(owner.client, member.user._id);

    assert.equal(result.status, 201);
    assert.equal(result.body.user.email, member.user.email);
    assert.ok(result.body.token.length >= 20, 'token should be long enough to be unguessable');
    assert.ok(
      new Date(result.body.expiresAt).getTime() > Date.now(),
      'token should not be born expired',
    );

    // Only the digest is stored; the raw token is never readable again.
    const stored = await PasswordReset.find({ user: member.user._id }).lean();
    assert.equal(stored.length, 1);
    assert.notEqual(stored[0].tokenHash, result.body.token);
    assert.match(stored[0].tokenHash, /^[a-f0-9]{64}$/);

    const activity = await owner.client.get<ActivityEntry[]>(`/projects/${project._id}/activity`);
    assert.equal(activity.status, 200);
    const resetEntries = activity.body.filter((entry) => entry.verb === 'password_reset');
    assert.ok(resetEntries.length >= 1, 'issuing a token must be in the activity log');
    assert.equal(resetEntries[0].target.type, 'member');
    assert.equal(resetEntries[0].target.id, member.user._id);
  });

  it('supersedes an earlier token and rejects unknown members', async () => {
    const first = await issue(owner.client, member.user._id);
    const second = await issue(owner.client, member.user._id);
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);

    const stale = await redeem(first.body.token);
    assert.equal(stale.status, 400, 'the superseded token must not work');

    const missing = await issue(owner.client, '6af7f76797f39e837ae5d204');
    assert.equal(missing.status, 404);

    const self = await issue(owner.client, owner.user._id);
    assert.equal(self.status, 400);
  });

  it('lets a member redeem exactly once and ends their old sessions', async () => {
    const grant = await issue(owner.client, member.user._id);
    assert.equal(grant.status, 201);

    // A live session before the reset: its refresh cookie is what must die.
    const before = await signIn(member.user.email, PASSWORD);
    assert.equal(before.status, 200, `login failed: ${JSON.stringify(before.body)}`);
    const oldRefreshCookie = member.client.refreshCookie;
    assert.ok(oldRefreshCookie, 'login should have set a refresh cookie');

    const reset = await redeem(grant.body.token, 'brand-new-pass');
    assert.equal(reset.status, 204);

    const replay = await redeem(grant.body.token, 'another-pass');
    assert.equal(replay.status, 400, 'a token must only ever work once');
    assert.deepEqual(replay.body, {
      error: 'invalid_reset_token',
      message: 'That reset token is invalid or expired',
    } as never);

    // The old password is gone and the new one works.
    const oldLogin = await signIn(member.user.email, PASSWORD);
    assert.equal(oldLogin.status, 401);
    const newLogin = await signIn(member.user.email, 'brand-new-pass');
    assert.equal(
      newLogin.status,
      200,
      `new password should work: ${JSON.stringify(newLogin.body)}`,
    );

    // The session that existed before the reset cannot be renewed.
    const refreshClient = member.client;
    refreshClient.accessToken = null;
    refreshClient.refreshCookie = oldRefreshCookie;
    const refreshed = await refreshClient.post<unknown>('/auth/refresh');
    assert.equal(refreshed.status, 401, 'a pre-reset refresh token must be rejected');
    assert.equal(refreshClient.refreshCookie, null, 'the stale cookie should be cleared');
  });

  it('rejects an expired token', async () => {
    const grant = await issue(owner.client, member.user._id);
    assert.equal(grant.status, 201);

    await PasswordReset.updateMany(
      { user: member.user._id },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );

    const expired = await redeem(grant.body.token);
    assert.equal(expired.status, 400);

    const unknown = await redeem('never-issued-token-value-123456');
    assert.equal(unknown.status, 400);

    // A rejected token is still unconsumed, so the member is not locked out.
    const relogin = await signIn(member.user.email, 'brand-new-pass');
    assert.equal(relogin.status, 200);
  });
});
