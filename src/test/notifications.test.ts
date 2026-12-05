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

interface Notification {
  _id: string;
  type: string;
  read: boolean;
  payload: { taskId?: string; text?: string };
}

describe('notifications', () => {
  let api: TestApi;
  let owner: Session;
  let member: Session;
  let outsider: Session;
  let project: Project;

  before(async () => {
    api = await startApi();
    owner = await registerUser(api, 'Ada Lovelace', 'notify-owner@test.dev');
    member = await registerUser(api, 'Grace Hopper', 'notify-member@test.dev');
    outsider = await registerUser(api, 'Linus Torvalds', 'notify-outsider@test.dev');
    project = await createProject(owner.client, 'Notify', 'NTF');

    await owner.client.post(`/projects/${project._id}/members`, {
      email: member.user.email,
      role: 'member',
    });
  });

  after(async () => {
    await api.close();
  });

  it('notifies a new assignee and tracks the unread count', async () => {
    const board = await getBoard(owner.client, project._id);

    await createTask(owner.client, {
      projectId: project._id,
      columnId: board.columns[0]._id,
      title: 'Assigned work',
      assignees: [member.user._id],
    });

    const list = await member.client.get<Notification[]>('/notifications');
    assert.equal(list.status, 200);
    assert.equal(list.body.length, 1);
    assert.equal(list.body[0].type, 'assigned');
    assert.equal(list.body[0].read, false);

    const unread = await member.client.get<{ count: number }>('/notifications/unread-count');
    assert.equal(unread.body.count, 1);
  });

  it('does not notify the actor who assigned the task', async () => {
    const own = await owner.client.get<Notification[]>('/notifications');
    assert.equal(own.body.length, 0);
  });

  it('marks one notification read', async () => {
    const list = await member.client.get<Notification[]>('/notifications');
    const target = list.body[0];

    const read = await member.client.post<Notification>(`/notifications/${target._id}/read`);
    assert.equal(read.status, 200);
    assert.equal(read.body.read, true);

    const unread = await member.client.get<{ count: number }>('/notifications/unread-count');
    assert.equal(unread.body.count, 0);
  });

  it('marks everything read at once', async () => {
    const board = await getBoard(owner.client, project._id);

    await createTask(owner.client, {
      projectId: project._id,
      columnId: board.columns[0]._id,
      title: 'Second assignment',
      assignees: [member.user._id],
    });

    const before = await member.client.get<{ count: number }>('/notifications/unread-count');
    assert.equal(before.body.count, 1);

    const cleared = await member.client.post('/notifications/read-all');
    assert.equal(cleared.status, 204);

    const after = await member.client.get<{ count: number }>('/notifications/unread-count');
    assert.equal(after.body.count, 0);
  });

  it('keeps notifications private to their recipient', async () => {
    const other = await outsider.client.get<Notification[]>('/notifications');
    assert.equal(other.status, 200);
    assert.equal(other.body.length, 0);

    const list = await member.client.get<Notification[]>('/notifications');
    const stolen = await outsider.client.post(`/notifications/${list.body[0]._id}/read`);
    assert.equal(stolen.status, 404);
  });
});
