import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { Task as TaskModel } from '../models/Task';
import {
  createProject,
  createTask,
  getBoard,
  registerUser,
  startApi,
  type Board,
  type Session,
  type Task,
  type TestApi,
} from './harness';

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type SaveFn = (this: { _id: unknown }) => Promise<unknown>;

/**
 * Holds the first `save()` of one task until the test releases it.
 *
 * A read-modify-save move reaches `save()` after it has read the task and
 * before it writes, which is exactly the window that goes stale. Pausing there
 * makes the interleaving a fact instead of a scheduling coincidence: the edit
 * is guaranteed to land while the move is still holding its stale copy. The
 * conditional write the route uses after the fix never calls `save()`, so the
 * gate simply never fires.
 */
function pauseSaveFor(taskId: string) {
  const proto = TaskModel.prototype as unknown as { save: SaveFn };
  const original = proto.save;
  let release: (() => void) | null = null;
  let markReached: (() => void) | null = null;

  const reachedSave = new Promise<void>((resolve) => {
    markReached = resolve;
  });

  proto.save = async function patchedSave(this: { _id: unknown }) {
    if (String(this._id) === taskId && markReached) {
      const signal = markReached;
      markReached = null;
      signal();
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    }

    return original.call(this as never);
  };

  return {
    reachedSave,
    release: () => release?.(),
    restore: () => {
      proto.save = original;
    },
  };
}

describe('task moves', () => {
  let api: TestApi;
  let session: Session;
  let projectId: string;
  let board: Board;
  let task: Task;

  before(async () => {
    api = await startApi();
    session = await registerUser(api, 'Ada Lovelace', 'moves@test.dev');
    const project = await createProject(session.client, 'Moves', 'MOV');
    projectId = project._id;
    board = await getBoard(session.client, projectId);
    task = await createTask(session.client, {
      projectId,
      columnId: board.columns[0]._id,
      title: 'Ship it',
    });
  });

  after(async () => {
    await api.close();
  });

  it('applies a move and returns the authoritative rank', async () => {
    const result = await session.client.patch<{ task: Task; prev: { rank: string } }>(
      `/tasks/${task._id}/move`,
      { columnId: board.columns[2]._id, clientMutationId: 'move-once' },
    );

    assert.equal(result.status, 200);
    assert.equal(result.body.task.column, board.columns[2]._id);
    assert.equal(typeof result.body.task.rank, 'string');
    // The rank is server-owned; an empty destination column reuses the first rank.
    assert.ok(result.body.task.rank.length > 0);
  });

  it('skips a replayed clientMutationId and leaves the task untouched', async () => {
    const applied = await session.client.patch<{ task: Task }>(`/tasks/${task._id}/move`, {
      columnId: board.columns[2]._id,
      clientMutationId: 'duplicate-check',
    });
    assert.equal(applied.status, 200);

    const replay = await session.client.patch<{ skipped?: boolean; task?: Task }>(
      `/tasks/${task._id}/move`,
      {
        // A different target: if the replay were applied, the column would change.
        columnId: board.columns[0]._id,
        clientMutationId: 'duplicate-check',
      },
    );

    assert.equal(replay.status, 200);
    assert.equal(replay.body.skipped, true);
    assert.equal(replay.body.task, undefined);

    const stored = (await getBoard(session.client, projectId)).tasks.find(
      (item) => item._id === task._id,
    );
    assert.equal(stored?.column, board.columns[2]._id);
    assert.equal(stored?.rank, applied.body.task.rank);
  });

  it('rejects a column from another project', async () => {
    const other = await createProject(session.client, 'Other', 'OTH');
    const otherBoard = await getBoard(session.client, other._id);

    const result = await session.client.patch<{ error: string }>(`/tasks/${task._id}/move`, {
      columnId: otherBoard.columns[0]._id,
      clientMutationId: 'cross-project',
    });

    assert.equal(result.status, 400);
    assert.equal(result.body.error, 'invalid_column');
  });
});

describe('task move concurrency', () => {
  let api: TestApi;
  let session: Session;
  let projectId: string;
  let board: Board;

  before(async () => {
    api = await startApi();
    session = await registerUser(api, 'Katherine Johnson', 'collision@test.dev');
    const project = await createProject(session.client, 'Collision', 'COL');
    projectId = project._id;
    board = await getBoard(session.client, projectId);
  });

  after(async () => {
    await api.close();
  });

  /** A fresh task parked at version 3 by two ordinary edits. */
  async function taskAtVersion3(title: string): Promise<Task> {
    const created = await createTask(session.client, {
      projectId,
      columnId: board.columns[0]._id,
      title,
    });

    let version = created.version;
    for (let edit = 0; edit < 2; edit += 1) {
      const result = await session.client.patch<Task>(`/tasks/${created._id}`, {
        title: `${title} (edit ${edit})`,
        version,
      });
      assert.equal(result.status, 200, JSON.stringify(result.body));
      version = result.body.version;
    }

    assert.equal(version, 3);
    return { ...created, version };
  }

  it('counts an overlapping edit and move as two version bumps', async () => {
    const task = await taskAtVersion3('Overlap');
    const gate = pauseSaveFor(task._id);

    try {
      const moved = session.client.patch<{ task: Task }>(`/tasks/${task._id}/move`, {
        columnId: board.columns[1]._id,
        clientMutationId: 'overlap-move',
      });

      // Wait until the move is holding its stale copy. A conditional write
      // never reaches save(), so this resolves false and the edit simply races
      // it — both outcomes are valid once versions cannot collide.
      const paused = await Promise.race([
        gate.reachedSave.then(() => true),
        delay(250).then(() => false),
      ]);

      const editResult = await session.client.patch<Task>(`/tasks/${task._id}`, {
        title: 'Edited during the drag',
        version: task.version,
      });

      // Now let the paused write go: a stale read-modify-save overwrites the
      // version the edit just claimed, which is the collision under test.
      gate.release();

      const moveResult = await moved;
      const stored = (await getBoard(session.client, projectId)).tasks.find(
        (item) => item._id === task._id,
      );

      assert.ok(stored, 'task is missing from the board');

      const accepted = [editResult.status, moveResult.status].filter(
        (status) => status === 200,
      ).length;

      // Order-independent invariant: every accepted write bumps the version by
      // exactly one, so no two states can end up sharing a version.
      assert.equal(
        stored.version,
        task.version + accepted,
        paused
          ? `${accepted} writes were accepted but the version only reached ${stored.version}`
          : 'the stored version must match the accepted writes',
      );

      if (editResult.status === 200) {
        assert.equal(stored.title, 'Edited during the drag', 'the move must not revert the edit');
      }

      if (moveResult.status === 200) {
        assert.equal(stored.column, board.columns[1]._id, 'the move should have landed');
      }

      if (editResult.status === 200 && moveResult.status === 200) {
        // Two accepted writes must never describe themselves with one version.
        assert.notEqual(editResult.body.version, moveResult.body.task.version);
      }
    } finally {
      gate.restore();
    }
  });

  it('lets only one of two moves from the same placement land', async () => {
    const task = await taskAtVersion3('Conflicting moves');

    type MoveResponse = { task: Task; error?: string };
    const first = session.client.patch<MoveResponse>(`/tasks/${task._id}/move`, {
      columnId: board.columns[1]._id,
      clientMutationId: 'conflict-a',
    });
    const second = session.client.patch<MoveResponse>(`/tasks/${task._id}/move`, {
      columnId: board.columns[2]._id,
      clientMutationId: 'conflict-b',
    });

    const [a, b] = await Promise.all([first, second]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);

    const winner = (a.status === 200 ? a : b).body.task;
    const loser = (a.status === 409 ? a : b).body;

    assert.equal(loser.error, 'stale_move');
    assert.equal(loser.task.column, winner.column);
    assert.equal(loser.task.rank, winner.rank);

    const stored = (await getBoard(session.client, projectId)).tasks.find(
      (item) => item._id === task._id,
    );

    assert.ok(stored, 'task is missing from the board');
    assert.equal(stored.column, winner.column);
    assert.equal(stored.rank, winner.rank);
    assert.equal(stored.version, 4);
  });
});

describe('task updates', () => {
  let api: TestApi;
  let session: Session;
  let projectId: string;
  let board: Board;
  let task: Task;

  before(async () => {
    api = await startApi();
    session = await registerUser(api, 'Grace Hopper', 'edits@test.dev');
    const project = await createProject(session.client, 'Edits', 'EDT');
    projectId = project._id;
    board = await getBoard(session.client, projectId);
    task = await createTask(session.client, {
      projectId,
      columnId: board.columns[0]._id,
      title: 'Draft',
    });
  });

  after(async () => {
    await api.close();
  });

  /** Re-read the stored version, the way a client would before editing. */
  async function currentTask(): Promise<Task> {
    const fresh = await getBoard(session.client, projectId);
    const stored = fresh.tasks.find((item) => item._id === task._id);
    assert.ok(stored, 'seed task is missing from the board');
    return stored;
  }

  it('requires the version it is guarding against', async () => {
    const result = await session.client.patch<{ error: string }>(`/tasks/${task._id}`, {
      title: 'No version',
    });

    assert.equal(result.status, 422);
    assert.equal(result.body.error, 'validation_error');
  });

  it('applies an edit when the version matches', async () => {
    const { version } = await currentTask();

    const result = await session.client.patch<Task>(`/tasks/${task._id}`, {
      title: 'Edited',
      version,
    });

    assert.equal(result.status, 200);
    assert.equal(result.body.title, 'Edited');
    assert.equal(result.body.version, version + 1);
  });

  it('rejects a stale version and returns the current task', async () => {
    const { version } = await currentTask();

    const winner = await session.client.patch<Task>(`/tasks/${task._id}`, {
      title: 'Winner',
      version,
    });
    assert.equal(winner.status, 200);

    // A second editor still holding the old version must not clobber it.
    const stale = await session.client.patch<{ error: string; task: Task }>(`/tasks/${task._id}`, {
      title: 'Loser',
      version,
    });

    assert.equal(stale.status, 409);
    assert.equal(stale.body.error, 'stale_version');
    assert.equal(stale.body.task.title, 'Winner');
    assert.equal(stale.body.task.version, version + 1);

    const stored = await currentTask();
    assert.equal(stored.title, 'Winner');
  });

  it('lets only one of two same-version edits through', async () => {
    const { version } = await currentTask();

    const results = await Promise.all([
      session.client.patch<{ error?: string }>(`/tasks/${task._id}`, {
        title: 'First',
        version,
      }),
      session.client.patch<{ error?: string }>(`/tasks/${task._id}`, {
        title: 'Second',
        version,
      }),
    ]);

    const statuses = results.map((result) => result.status).sort();
    assert.deepEqual(statuses, [200, 409]);
  });

  it('leaves the version alone when there is nothing to change', async () => {
    const { version } = await currentTask();

    const result = await session.client.patch<Task>(`/tasks/${task._id}`, { version });

    assert.equal(result.status, 200);
    assert.equal(result.body.version, version);
  });
});
