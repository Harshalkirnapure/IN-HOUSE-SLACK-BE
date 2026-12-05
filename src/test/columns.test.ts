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
  type TestApi,
} from './harness';

/** The column routes also return the owning project and the WIP limit. */
type ManagedColumn = Column & { project: string; wipLimit: number | null };

describe('column management', () => {
  let api: TestApi;
  let owner: Session;
  let outsider: Session;
  let project: Project;

  before(async () => {
    api = await startApi();
    owner = await registerUser(api, 'Ada Lovelace', 'columns-owner@test.dev');
    outsider = await registerUser(api, 'Linus Torvalds', 'columns-outsider@test.dev');
    project = await createProject(owner.client, 'Columns', 'COL');
  });

  after(async () => {
    await api.close();
  });

  /** A column the case owns, so no case inherits another's leftovers. */
  async function addColumn(title: string): Promise<ManagedColumn> {
    const created = await owner.client.post<ManagedColumn>('/columns', {
      projectId: project._id,
      title,
    });

    assert.equal(created.status, 201, `could not create ${title}: ${JSON.stringify(created.body)}`);
    return created.body;
  }

  it('appends a new column after the last one', async () => {
    const before = await getBoard(owner.client, project._id);

    const created = await addColumn('Review');
    assert.equal(created.project, project._id);

    const board = await getBoard(owner.client, project._id);
    assert.deepEqual(
      board.columns.map((column) => column.title),
      [...before.columns.map((column) => column.title), 'Review'],
    );
  });

  it('renames a column and sets, then clears, its WIP limit', async () => {
    const target = await addColumn('Triage');

    const renamed = await owner.client.patch<ManagedColumn>(`/columns/${target._id}`, {
      title: 'Doing',
      wipLimit: 4,
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.title, 'Doing');
    assert.equal(renamed.body.wipLimit, 4);

    // A limit-only patch must leave the title alone, and null clears the limit.
    const cleared = await owner.client.patch<ManagedColumn>(`/columns/${target._id}`, {
      wipLimit: null,
    });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.title, 'Doing');
    assert.equal(cleared.body.wipLimit, null);

    // The patch answers with the document in memory, so re-read to prove it saved.
    const board = await getBoard(owner.client, project._id);
    assert.equal(board.columns.find((column) => column._id === target._id)?.title, 'Doing');
  });

  it('deletes a column and the tasks that live in it', async () => {
    const doomed = await addColumn('Temporary');
    const spare = await addColumn('Kept');

    await createTask(owner.client, {
      projectId: project._id,
      columnId: doomed._id,
      title: 'Goes with the column',
    });
    await createTask(owner.client, {
      projectId: project._id,
      columnId: spare._id,
      title: 'Stays',
    });

    const before = await getBoard(owner.client, project._id);
    const doomedTaskIds = before.tasks
      .filter((task) => task.column === doomed._id)
      .map((task) => task._id);
    assert.equal(doomedTaskIds.length, 1);

    const deleted = await owner.client.request<null>('DELETE', `/columns/${doomed._id}`);
    assert.equal(deleted.status, 204);

    const remaining = await getBoard(owner.client, project._id);
    assert.ok(!remaining.columns.some((column) => column._id === doomed._id));
    // Only the doomed column's tasks go; anything else on the board survives.
    assert.deepEqual(
      remaining.tasks.map((task) => task._id).sort(),
      before.tasks
        .map((task) => task._id)
        .filter((id) => !doomedTaskIds.includes(id))
        .sort(),
    );
  });

  it('rejects an empty title and an out-of-range WIP limit', async () => {
    const empty = await owner.client.post<{ error: string }>('/columns', {
      projectId: project._id,
      title: '   ',
    });
    assert.equal(empty.status, 422);
    assert.equal(empty.body.error, 'validation_error');

    const target = await addColumn('Limits');
    const tooWide = await owner.client.patch<{ error: string }>(`/columns/${target._id}`, {
      wipLimit: 100,
    });
    assert.equal(tooWide.status, 422);
    assert.equal(tooWide.body.error, 'validation_error');
  });

  it('answers an unknown column with 404 and a malformed id with 400', async () => {
    // The lookup runs before the guard, so an unknown id is a 404 rather than
    // the guard's 403. Ids are unguessable, so this reveals nothing usable.
    const missing = await owner.client.patch<{ error: string }>(`/columns/${MISSING_ID}`, {
      title: 'Ghost',
    });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error, 'not_found');

    const malformed = await owner.client.patch<{ error: string }>('/columns/not-an-id', {
      title: 'Ghost',
    });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.error, 'invalid_id');
  });

  it('refuses column mutations from a non-member and changes nothing', async () => {
    const target = await addColumn('Protected');
    const before = await getBoard(owner.client, project._id);

    const renamed = await outsider.client.patch<{ error: string }>(`/columns/${target._id}`, {
      title: 'Renamed by outsider',
    });
    const deleted = await outsider.client.request<{ error: string }>(
      'DELETE',
      `/columns/${target._id}`,
    );

    for (const result of [renamed, deleted]) {
      assert.equal(result.status, 403);
      assert.deepEqual(result.body, {
        error: 'forbidden',
        message: 'You are not a member of this project',
      });
    }

    const unchanged = await getBoard(owner.client, project._id);
    assert.deepEqual(
      unchanged.columns.map((column) => [column._id, column.title]),
      before.columns.map((column) => [column._id, column.title]),
    );
    assert.deepEqual(
      unchanged.tasks.map((task) => task._id),
      before.tasks.map((task) => task._id),
    );
  });
});
