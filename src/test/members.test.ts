import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import {
  createProject,
  getBoard,
  MISSING_ID,
  registerUser,
  startApi,
  type Project,
  type Session,
  type Task,
  type TestApi,
} from './harness';

const ROLE_REQUIRED = { error: 'role_required', message: 'Only an owner or admin can do that' };
const NOT_A_MEMBER = { error: 'forbidden', message: 'You are not a member of this project' };

describe('member lifecycle', () => {
  let api: TestApi;
  let owner: Session;
  let admin: Session;
  let member: Session;
  let outsider: Session;
  let project: Project;

  before(async () => {
    api = await startApi();
    owner = await registerUser(api, 'Ada Lovelace', 'lifecycle-owner@test.dev');
    admin = await registerUser(api, 'Grace Hopper', 'lifecycle-admin@test.dev');
    member = await registerUser(api, 'Linus Torvalds', 'lifecycle-member@test.dev');
    outsider = await registerUser(api, 'Ken Thompson', 'lifecycle-outsider@test.dev');
    project = await createProject(owner.client, 'Lifecycle', 'LC');

    assert.equal(
      (
        await owner.client.post<Project>(`/projects/${project._id}/members`, {
          email: admin.user.email,
          role: 'admin',
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await owner.client.post<Project>(`/projects/${project._id}/members`, {
          email: member.user.email,
          role: 'member',
        })
      ).status,
      200,
    );
  });

  after(async () => {
    await api.close();
  });

  it('lets an owner change a member role', async () => {
    const result = await owner.client.patch<Project>(
      `/projects/${project._id}/members/${member.user._id}`,
      {
        role: 'admin',
      },
    );
    assert.equal(result.status, 200);
    const promoted = result.body.members.find((entry) => entry.user._id === member.user._id);
    assert.equal(promoted?.role, 'admin');

    // Demote again so the later cases see a plain member.
    const demoted = await owner.client.patch<Project>(
      `/projects/${project._id}/members/${member.user._id}`,
      {
        role: 'member',
      },
    );
    assert.equal(demoted.status, 200);
    assert.equal(
      demoted.body.members.find((entry) => entry.user._id === member.user._id)?.role,
      'member',
    );
  });

  it('lets an admin change a member role', async () => {
    const result = await admin.client.patch<Project>(
      `/projects/${project._id}/members/${member.user._id}`,
      {
        role: 'admin',
      },
    );
    assert.equal(result.status, 200);

    // Restore.
    await owner.client.patch(`/projects/${project._id}/members/${member.user._id}`, {
      role: 'member',
    });
  });

  it('refuses to change the owner role', async () => {
    const result = await admin.client.patch<{ error: string }>(
      `/projects/${project._id}/members/${owner.user._id}`,
      { role: 'member' },
    );
    assert.equal(result.status, 400);
    assert.equal(result.body.error, 'owner_locked');
  });

  it('refuses to manage oneself', async () => {
    const result = await admin.client.patch<{ error: string }>(
      `/projects/${project._id}/members/${admin.user._id}`,
      { role: 'member' },
    );
    assert.equal(result.status, 400);
    assert.equal(result.body.error, 'self_manage');
  });

  it('refuses a plain member changing roles', async () => {
    const result = await member.client.patch<{ error: string }>(
      `/projects/${project._id}/members/${admin.user._id}`,
      { role: 'member' },
    );
    assert.equal(result.status, 403);
    assert.deepEqual(result.body, ROLE_REQUIRED);
  });

  it('refuses a non-member changing roles', async () => {
    const result = await outsider.client.patch<{ error: string }>(
      `/projects/${project._id}/members/${member.user._id}`,
      { role: 'member' },
    );
    assert.equal(result.status, 403);
    assert.deepEqual(result.body, NOT_A_MEMBER);
  });

  it('answers a missing member as 404', async () => {
    const result = await owner.client.patch<{ error: string }>(
      `/projects/${project._id}/members/${MISSING_ID}`,
      { role: 'member' },
    );
    assert.equal(result.status, 404);
    assert.equal(result.body.error, 'not_found');
  });

  it('rejects a malformed member id', async () => {
    const result = await owner.client.patch<{ error: string }>(
      `/projects/${project._id}/members/not-an-id`,
      { role: 'member' },
    );
    assert.equal(result.status, 400);
    assert.equal(result.body.error, 'invalid_id');
  });

  it('rejects an invalid role value', async () => {
    const result = await owner.client.patch<{ error: string }>(
      `/projects/${project._id}/members/${member.user._id}`,
      { role: 'owner' },
    );
    assert.equal(result.status, 422);
  });

  it('removes a member and pulls them from task assignees', async () => {
    const board = await getBoard(owner.client, project._id);
    const task = await owner.client.post<Task>('/tasks', {
      projectId: project._id,
      columnId: board.columns[0]._id,
      title: 'Assigned to departing member',
      assignees: [member.user._id],
    });
    assert.equal(task.status, 201);

    const removed = await owner.client.request<null>(
      'DELETE',
      `/projects/${project._id}/members/${member.user._id}`,
    );
    assert.equal(removed.status, 204);

    // The removed member can no longer see the project.
    const after = await member.client.get<{ error: string }>(`/projects/${project._id}`);
    assert.equal(after.status, 403);
    assert.equal(after.body.error, 'forbidden');

    const boardAfter = await owner.client.get<{ tasks: Task[] }>(`/projects/${project._id}/board`);
    assert.equal(boardAfter.status, 200);
    const updated = boardAfter.body.tasks.find((entry) => entry._id === task.body._id);
    assert.ok(updated, 'task must survive removal');
    assert.deepEqual(
      updated.assignees.map((entry) => entry._id),
      [],
      'the removed member must be pulled from assignees',
    );
  });

  it('refuses to remove the owner', async () => {
    const result = await admin.client.request<{ error: string }>(
      'DELETE',
      `/projects/${project._id}/members/${owner.user._id}`,
    );
    assert.equal(result.status, 400);
    assert.equal(result.body.error, 'owner_locked');
  });

  it('refuses to remove oneself', async () => {
    const result = await admin.client.request<{ error: string }>(
      'DELETE',
      `/projects/${project._id}/members/${admin.user._id}`,
    );
    assert.equal(result.status, 400);
    assert.equal(result.body.error, 'self_manage');
  });

  it('refuses removal by a plain member', async () => {
    // Re-add the member first so there is someone to remove.
    await owner.client.post(`/projects/${project._id}/members`, {
      email: member.user.email,
      role: 'member',
    });
    const result = await member.client.request<{ error: string }>(
      'DELETE',
      `/projects/${project._id}/members/${admin.user._id}`,
    );
    assert.equal(result.status, 403);
    assert.deepEqual(result.body, ROLE_REQUIRED);
  });

  it('lets a member leave, then blocks further access', async () => {
    const result = await member.client.post<null>(`/projects/${project._id}/leave`);
    assert.equal(result.status, 204);

    const after = await member.client.get<{ error: string }>(`/projects/${project._id}`);
    assert.equal(after.status, 403);
    assert.equal(after.body.error, 'forbidden');
  });

  it('refuses the owner leaving', async () => {
    const result = await owner.client.post<{ error: string }>(`/projects/${project._id}/leave`);
    assert.equal(result.status, 400);
    assert.equal(result.body.error, 'owner_locked');
  });

  it('refuses a non-member leaving', async () => {
    const result = await outsider.client.post<{ error: string }>(`/projects/${project._id}/leave`);
    assert.equal(result.status, 403);
    assert.deepEqual(result.body, NOT_A_MEMBER);
  });

  it('rejects a malformed project id on leave', async () => {
    const result = await owner.client.post<{ error: string }>('/projects/not-an-id/leave');
    assert.equal(result.status, 400);
    assert.equal(result.body.error, 'invalid_id');
  });
});
