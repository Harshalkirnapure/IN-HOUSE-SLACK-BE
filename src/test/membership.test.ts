import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import {
  createProject,
  createTask,
  getBoard,
  registerUser,
  startApi,
  type Project,
  type Session,
  type TestApi,
} from './harness';

describe('membership guards', () => {
  let api: TestApi;
  let owner: Session;
  let invitee: Session;
  let outsider: Session;
  let project: Project;

  before(async () => {
    api = await startApi();
    owner = await registerUser(api, 'Ada Lovelace', 'owner@test.dev');
    invitee = await registerUser(api, 'Grace Hopper', 'invitee@test.dev');
    outsider = await registerUser(api, 'Linus Torvalds', 'outsider@test.dev');
    project = await createProject(owner.client, 'Apollo', 'APL');
  });

  after(async () => {
    await api.close();
  });

  it('creates the three default columns for the owner', async () => {
    const board = await getBoard(owner.client, project._id);

    assert.deepEqual(
      board.columns.map((column) => column.title),
      ['To Do', 'In Progress', 'Done'],
    );
    assert.equal(board.tasks.length, 0);
  });

  it('hides the project from a non-member', async () => {
    for (const path of [
      `/projects/${project._id}`,
      `/projects/${project._id}/board`,
      `/projects/${project._id}/analytics`,
    ]) {
      const result = await invitee.client.get<{ error: string }>(path);
      assert.equal(result.status, 403, `expected 403 for ${path}`);
      assert.equal(result.body.error, 'forbidden');
    }
  });

  it('lets a member in once invited', async () => {
    const invited = await owner.client.post<Project>(`/projects/${project._id}/members`, {
      email: invitee.user.email,
      role: 'member',
    });

    assert.equal(invited.status, 200);
    assert.equal(invited.body.members.length, 2);

    const board = await invitee.client.get(`/projects/${project._id}/board`);
    assert.equal(board.status, 200);
  });

  it('blocks an outsider from mutating a task', async () => {
    const board = await getBoard(owner.client, project._id);
    const task = await createTask(owner.client, {
      projectId: project._id,
      columnId: board.columns[0]._id,
      title: 'Move me',
    });

    const result = await outsider.client.patch<{ error: string }>(`/tasks/${task._id}/move`, {
      columnId: board.columns[1]._id,
      clientMutationId: 'outsider-move',
    });

    assert.equal(result.status, 403);
    assert.equal(result.body.error, 'forbidden');
  });

  it('answers an outsider with 403 even when replaying a member mutation id', async () => {
    const board = await getBoard(owner.client, project._id);
    const task = await createTask(owner.client, {
      projectId: project._id,
      columnId: board.columns[0]._id,
      title: 'Replayed id',
    });

    // The owner uses the id first, so the server has already recorded it.
    const original = await owner.client.patch(`/tasks/${task._id}/move`, {
      columnId: board.columns[2]._id,
      clientMutationId: 'replayed-id',
    });
    assert.equal(original.status, 200);

    // Replaying it must be answered by authorization, not by the dedupe shortcut.
    const replay = await outsider.client.patch<{ error?: string; skipped?: boolean }>(
      `/tasks/${task._id}/move`,
      { columnId: board.columns[0]._id, clientMutationId: 'replayed-id' },
    );

    assert.equal(replay.status, 403);
    assert.equal(replay.body.error, 'forbidden');
    assert.equal(replay.body.skipped, undefined);
  });

  it('blocks an outsider from reading task comments', async () => {
    const board = await getBoard(owner.client, project._id);
    const task = board.tasks[0];

    const result = await outsider.client.get<{ error: string }>(`/tasks/${task._id}/comments`);
    assert.equal(result.status, 403);
  });

  it('rejects a malformed id before touching the database', async () => {
    const result = await owner.client.get<{ error: string }>('/projects/not-an-id');

    assert.equal(result.status, 400);
    assert.equal(result.body.error, 'invalid_id');
  });
});
