import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import {
  createProject,
  createTask,
  getBoard,
  hoursFromNow,
  registerUser,
  startApi,
  type Session,
  type TestApi,
} from './harness';

interface Analytics {
  perColumn: { title: string; count: number }[];
  overdue: number;
  upcoming: number;
  perAssignee: { userId: string; name: string; open: number; overdue: number }[];
  completedLast30d: { date: string; count: number }[];
}

describe('analytics', () => {
  let api: TestApi;
  let owner: Session;
  let member: Session;
  let projectId: string;
  let analyticsUrl: string;

  before(async () => {
    api = await startApi();
    owner = await registerUser(api, 'Ada Lovelace', 'analytics-owner@test.dev');
    member = await registerUser(api, 'Grace Hopper', 'analytics-member@test.dev');

    const project = await createProject(owner.client, 'Analytics', 'ANL');
    projectId = project._id;
    analyticsUrl = `/projects/${projectId}/analytics`;

    await owner.client.post(`/projects/${projectId}/members`, {
      email: member.user.email,
      role: 'member',
    });

    const board = await getBoard(owner.client, projectId);
    const [todo, inProgress, done] = board.columns;

    await createTask(owner.client, {
      projectId,
      columnId: todo._id,
      title: 'Already late',
      dueDate: hoursFromNow(-48),
      assignees: [member.user._id],
    });

    await createTask(owner.client, {
      projectId,
      columnId: todo._id,
      title: 'Due later this week',
      dueDate: hoursFromNow(48),
    });

    await createTask(owner.client, {
      projectId,
      columnId: inProgress._id,
      title: 'In progress',
      assignees: [member.user._id],
    });

    await createTask(owner.client, {
      projectId,
      columnId: done._id,
      title: 'Finished',
    });
  });

  after(async () => {
    await api.close();
  });

  it('counts tasks per column', async () => {
    const result = await owner.client.get<Analytics>(analyticsUrl);

    assert.equal(result.status, 200);
    assert.deepEqual(
      result.body.perColumn.map((column) => [column.title, column.count]),
      [
        ['To Do', 2],
        ['In Progress', 1],
        ['Done', 1],
      ],
    );
  });

  it('separates overdue from upcoming work', async () => {
    const { body } = await owner.client.get<Analytics>(analyticsUrl);

    assert.equal(body.overdue, 1);
    assert.equal(body.upcoming, 1);
  });

  it('reports open and overdue load per assignee', async () => {
    const { body } = await owner.client.get<Analytics>(analyticsUrl);
    const row = body.perAssignee.find((entry) => entry.userId === member.user._id);

    assert.ok(row, 'expected the assignee in the breakdown');
    assert.equal(row.name, 'Grace Hopper');
    assert.equal(row.open, 2);
    assert.equal(row.overdue, 1);
  });

  it('records the completion day for finished work', async () => {
    const { body } = await owner.client.get<Analytics>(analyticsUrl);

    assert.equal(body.completedLast30d.length, 1);
    assert.equal(body.completedLast30d[0].count, 1);
    assert.match(body.completedLast30d[0].date, /^\d{4}-\d{2}-\d{2}$/);
  });
});
