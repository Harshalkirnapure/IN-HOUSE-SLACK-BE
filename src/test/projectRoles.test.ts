import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import {
  createProject,
  createTask,
  getBoard,
  MISSING_ID,
  registerUser,
  startApi,
  type Column,
  type Project,
  type Session,
  type Task,
  type TestApi,
} from './harness';

const MANAGER_ONLY = { error: 'role_required', message: 'Only an owner or admin can do that' };
const NOT_A_MEMBER = { error: 'forbidden', message: 'You are not a member of this project' };

/** The move endpoint answers with the authoritative task and where it left. */
type MoveResponse = { task: Task; prev: { columnId: string; rank: string } };

describe('project role enforcement', () => {
  let api: TestApi;
  let owner: Session;
  let admin: Session;
  let member: Session;
  let project: Project;

  const invite = (role: 'admin' | 'member') => (session: Session) =>
    owner.client.post<Project>(`/projects/${project._id}/members`, {
      email: session.user.email,
      role,
    });

  before(async () => {
    api = await startApi();
    owner = await registerUser(api, 'Ada Lovelace', 'roles-owner@test.dev');
    admin = await registerUser(api, 'Grace Hopper', 'roles-admin@test.dev');
    member = await registerUser(api, 'Linus Torvalds', 'roles-member@test.dev');
    project = await createProject(owner.client, 'Roles', 'ROL');

    assert.equal((await invite('admin')(admin)).status, 200);
    assert.equal((await invite('member')(member)).status, 200);
  });

  after(async () => {
    await api.close();
  });

  it('lets only owners and admins invite, and an admin can invite', async () => {
    const sought = await registerUser(api, 'Barbara Liskov', 'roles-new@test.dev');

    const fromMember = await member.client.post<{ error: string }>(
      `/projects/${project._id}/members`,
      { email: sought.user.email, role: 'member' },
    );
    assert.equal(fromMember.status, 403);
    assert.deepEqual(fromMember.body, MANAGER_ONLY);

    // The refused invite must not have added anyone.
    const seen = await owner.client.get<Project>(`/projects/${project._id}`);
    assert.equal(seen.body.members.length, 3);

    const fromAdmin = await admin.client.post<Project>(`/projects/${project._id}/members`, {
      email: sought.user.email,
      role: 'member',
    });
    assert.equal(fromAdmin.status, 200);
    assert.equal(fromAdmin.body.members.length, 4);
  });

  it('refuses column changes from a plain member', async () => {
    const before = await getBoard(owner.client, project._id);
    const column = before.columns.find((entry) => entry.title === 'To Do');
    assert.ok(column, 'the default board must have a To Do column');

    const created = await member.client.post<{ error: string }>('/columns', {
      projectId: project._id,
      title: 'Sneaky',
    });
    assert.equal(created.status, 403);
    assert.deepEqual(created.body, MANAGER_ONLY);

    const renamed = await member.client.patch<{ error: string }>(`/columns/${column._id}`, {
      title: 'Renamed by member',
    });
    assert.equal(renamed.status, 403);

    const deleted = await member.client.request<{ error: string }>(
      'DELETE',
      `/columns/${column._id}`,
    );
    assert.equal(deleted.status, 403);

    // None of the three may have landed, whatever the board already holds.
    const unchanged = await getBoard(owner.client, project._id);
    assert.deepEqual(
      unchanged.columns.map((entry) => [entry._id, entry.title]),
      before.columns.map((entry) => [entry._id, entry.title]),
    );
  });

  it('lets an admin create, rename and delete a column', async () => {
    const created = await admin.client.post<Column>('/columns', {
      projectId: project._id,
      title: 'Review',
    });
    assert.equal(created.status, 201);

    const renamed = await admin.client.patch<Column>(`/columns/${created.body._id}`, {
      title: 'In review',
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.title, 'In review');

    const deleted = await admin.client.request<null>('DELETE', `/columns/${created.body._id}`);
    assert.equal(deleted.status, 204);
  });

  it('refuses task deletion from a plain member and allows an admin', async () => {
    const board = await getBoard(owner.client, project._id);
    const task = await createTask(owner.client, {
      projectId: project._id,
      columnId: board.columns[0]._id,
      title: 'Ship it',
    });

    const refused = await member.client.request<{ error: string }>('DELETE', `/tasks/${task._id}`);
    assert.equal(refused.status, 403);
    assert.deepEqual(refused.body, MANAGER_ONLY);

    const stillThere = await getBoard(owner.client, project._id);
    assert.ok(
      stillThere.tasks.some((entry) => entry._id === task._id),
      'task must survive a 403',
    );

    const allowed = await admin.client.request<null>('DELETE', `/tasks/${task._id}`);
    assert.equal(allowed.status, 204);
  });

  it('still lets a plain member work the board', async () => {
    const board = await getBoard(member.client, project._id);
    const [first, second] = board.columns;

    const created = await createTask(member.client, {
      projectId: project._id,
      columnId: first._id,
      title: 'Member task',
    });
    assert.equal(created.title, 'Member task');

    const edited = await member.client.patch<Task>(`/tasks/${created._id}`, {
      version: created.version,
      title: 'Member task edited',
    });
    assert.equal(edited.status, 200);

    const moved = await member.client.patch<MoveResponse>(`/tasks/${created._id}/move`, {
      columnId: second._id,
      clientMutationId: 'role-test-move-1',
    });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.task.column, second._id);
  });

  it('answers a non-member exactly as it answers a missing project', async () => {
    const outsider = await registerUser(api, 'Ken Thompson', 'roles-outsider@test.dev');

    const invited = await outsider.client.post<{ error: string; message: string }>(
      `/projects/${project._id}/members`,
      { email: outsider.user.email, role: 'member' },
    );
    const invitedOnMissing = await outsider.client.post<{ error: string; message: string }>(
      `/projects/${MISSING_ID}/members`,
      { email: outsider.user.email, role: 'member' },
    );

    assert.equal(invited.status, 403);
    assert.equal(invitedOnMissing.status, 403);
    assert.deepEqual(invited.body, NOT_A_MEMBER);
    assert.deepEqual(invited.body, invitedOnMissing.body);

    // The guard is shared, so the column route must not answer differently.
    const column = await outsider.client.post<{ error: string }>('/columns', {
      projectId: project._id,
      title: 'Probe',
    });
    const columnOnMissing = await outsider.client.post<{ error: string }>('/columns', {
      projectId: MISSING_ID,
      title: 'Probe',
    });

    assert.deepEqual(column.body, NOT_A_MEMBER);
    assert.deepEqual(column.body, columnOnMissing.body);
  });
});
