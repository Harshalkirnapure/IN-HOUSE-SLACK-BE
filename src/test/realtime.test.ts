import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { io, type Socket } from 'socket.io-client';

import { getIO } from '../realtime/io';
import {
  createProject,
  createTask,
  getBoard,
  registerUser,
  startApi,
  type Session,
  type TestApi,
} from './harness';

interface JoinAck {
  ok: boolean;
  error?: string;
  online?: string[];
}

interface TaskEvent {
  task: { _id: string; title: string };
  originSocketId?: string;
}

interface TypingPayload {
  taskId: string;
  userId: string;
  typing: boolean;
}

interface CommentEvent {
  comment: { _id: string; body: string };
  originSocketId?: string;
}

interface ActivityEvent {
  activity: { _id: string; verb: string };
}

interface NotificationEvent {
  notification: { _id: string; type: string };
}

interface Collected<T> {
  events: T[];
  stop: () => void;
}

/** Test-only broadcast used as a fence; the server has no handler for it. */
const FENCE_EVENT = 'test:fence';

let fenceSeq = 0;

function collect<T>(socket: Socket, event: string): Collected<T> {
  const events: T[] = [];
  const handler = (payload: T) => {
    events.push(payload);
  };

  socket.on(event, handler);
  return { events, stop: () => socket.off(event, handler) };
}

function waitForEvent<T>(socket: Socket, event: string, id?: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const handler = (payload: T) => {
      if (id !== undefined && (payload as { id?: string }).id !== id) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    };

    // Safety net for a stuck connection, not a timing assumption.
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`timed out waiting for ${event}`));
    }, 5_000);

    socket.on(event, handler);
  });
}

/**
 * Runs `action`, then broadcasts a fence to every socket on the server. When
 * the fence has been received, any event the server sent before it has already
 * been delivered on that connection, so "nothing arrived" is a fact rather than
 * a guess about elapsed time.
 */
async function afterFence(
  sockets: Socket[],
  action: () => Promise<void> = async () => {},
): Promise<void> {
  fenceSeq += 1;
  const id = `fence-${fenceSeq}`;
  const arrivals = sockets.map((socket) => waitForEvent<{ id: string }>(socket, FENCE_EVENT, id));

  await action();
  getIO().emit(FENCE_EVENT, { id });

  await Promise.all(arrivals);
}

function connect(api: TestApi, token: string): Promise<Socket> {
  const socket = io(api.origin, {
    auth: { token },
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error('socket connect timed out'));
    }, 5_000);

    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });

    socket.once('connect_error', (error: Error) => {
      clearTimeout(timer);
      socket.disconnect();
      reject(error);
    });
  });
}

function join(socket: Socket, projectId: string): Promise<JoinAck> {
  return new Promise((resolve) => {
    socket.emit('project:join', projectId, resolve);
  });
}

describe('realtime', () => {
  let api: TestApi;
  let owner: Session;
  let member: Session;
  let outsider: Session;
  let projectId: string;
  let todoColumnId: string;

  let ownerSocket: Socket;
  let memberSocket: Socket;
  let outsiderSocket: Socket;

  before(async () => {
    api = await startApi();
    owner = await registerUser(api, 'Ada Lovelace', 'rt-owner@test.dev');
    member = await registerUser(api, 'Grace Hopper', 'rt-member@test.dev');
    outsider = await registerUser(api, 'Linus Torvalds', 'rt-outsider@test.dev');

    const project = await createProject(owner.client, 'Realtime', 'RT');
    projectId = project._id;

    await owner.client.post(`/projects/${projectId}/members`, {
      email: member.user.email,
      role: 'member',
    });

    const board = await getBoard(owner.client, projectId);
    todoColumnId = board.columns[0]._id;

    ownerSocket = await connect(api, owner.client.accessToken ?? '');
    memberSocket = await connect(api, member.client.accessToken ?? '');
    outsiderSocket = await connect(api, outsider.client.accessToken ?? '');
  });

  after(async () => {
    for (const socket of [ownerSocket, memberSocket, outsiderSocket]) {
      socket?.disconnect();
    }
    await api.close();
  });

  it('refuses the handshake without a token', async () => {
    await assert.rejects(connect(api, ''), /unauthorized/i);
  });

  it('refuses project:join from a non-member', async () => {
    const ack = await join(outsiderSocket, projectId);

    assert.equal(ack.ok, false);
    assert.equal(ack.error, 'forbidden');
  });

  it('lets members join and reports who is online', async () => {
    const ownerAck = await join(ownerSocket, projectId);
    assert.equal(ownerAck.ok, true);
    assert.deepEqual(ownerAck.online, [owner.user._id]);

    const memberAck = await join(memberSocket, projectId);
    assert.equal(memberAck.ok, true);
    assert.deepEqual(new Set(memberAck.online), new Set([owner.user._id, member.user._id]));
  });

  it('fans a new task out to the project room with originSocketId', async () => {
    const forOwner = collect<TaskEvent>(ownerSocket, 'task:created');
    const forMember = collect<TaskEvent>(memberSocket, 'task:created');
    const forOutsider = collect<TaskEvent>(outsiderSocket, 'task:created');

    let createdId = '';
    await afterFence([ownerSocket, memberSocket, outsiderSocket], async () => {
      const created = await owner.client.post<TaskEvent['task']>(
        '/tasks',
        { projectId, columnId: todoColumnId, title: 'Fan-out task' },
        // The creating tab identifies itself so it can ignore its own echo.
        { 'x-socket-id': ownerSocket.id as string },
      );
      assert.equal(created.status, 201);
      createdId = created.body._id;
    });

    forOwner.stop();
    forMember.stop();
    forOutsider.stop();

    assert.equal(forOwner.events.length, 1);
    assert.equal(forMember.events.length, 1);
    assert.equal(forOwner.events[0].task.title, 'Fan-out task');
    assert.equal(forMember.events[0].task._id, createdId);
    // Both deliveries carry the originating socket, which is what lets the
    // authoring tab drop its own event instead of rendering it twice.
    assert.equal(forOwner.events[0].originSocketId, ownerSocket.id);
    assert.equal(forMember.events[0].originSocketId, ownerSocket.id);
    // A socket outside the room sees nothing — proven by the fence, not a wait.
    assert.equal(forOutsider.events.length, 0);
  });

  it('does not replay missed events after a reconnect, and re-joins cleanly', async () => {
    memberSocket.disconnect();

    // Work happens while that tab is offline.
    await createTask(owner.client, {
      projectId,
      columnId: todoColumnId,
      title: 'Created while offline',
    });

    memberSocket = await connect(api, member.client.accessToken ?? '');

    const missed = collect<TaskEvent>(memberSocket, 'task:created');
    await afterFence([memberSocket]);
    missed.stop();

    // The server keeps no backlog: the client has to refetch to catch up.
    assert.equal(missed.events.length, 0);

    const refreshed = await getBoard(member.client, projectId);
    assert.ok(
      refreshed.tasks.some((task) => task.title === 'Created while offline'),
      'the REST snapshot is the re-sync source',
    );

    // Rooms do not survive a new handshake; re-joining restores live delivery.
    const rejoin = await join(memberSocket, projectId);
    assert.equal(rejoin.ok, true);

    const live = collect<TaskEvent>(memberSocket, 'task:created');
    await afterFence([memberSocket], async () => {
      await createTask(owner.client, {
        projectId,
        columnId: todoColumnId,
        title: 'After reconnect',
      });
    });
    live.stop();

    assert.equal(live.events.length, 1);
    assert.equal(live.events[0].task.title, 'After reconnect');
  });

  it('relays typing indicators to the room and never back to the sender', async () => {
    const task = await createTask(owner.client, {
      projectId,
      columnId: todoColumnId,
      title: 'Typing target',
    });

    const forMember = collect<TypingPayload>(memberSocket, 'typing:update');
    const forOwner = collect<TypingPayload>(ownerSocket, 'typing:update');
    const forOutsider = collect<TypingPayload>(outsiderSocket, 'typing:update');

    // Typing has no ack, so the peer's delivery is what proves the server ran.
    const startedArrival = waitForEvent<TypingPayload>(memberSocket, 'typing:update');
    ownerSocket.emit('typing:start', { taskId: task._id });
    const started = await startedArrival;

    assert.equal(started.taskId, task._id);
    assert.equal(started.typing, true);
    assert.equal(started.userId, owner.user._id);

    const stoppedArrival = waitForEvent<TypingPayload>(memberSocket, 'typing:update');
    ownerSocket.emit('typing:stop', { taskId: task._id });
    const stopped = await stoppedArrival;

    assert.equal(stopped.taskId, task._id);
    assert.equal(stopped.typing, false);

    await afterFence([ownerSocket, outsiderSocket]);
    forMember.stop();
    forOwner.stop();
    forOutsider.stop();

    assert.equal(forMember.events.length, 2);
    // The sender already shows its own typing state; an echo would double it.
    assert.equal(forOwner.events.length, 0);
    assert.equal(forOutsider.events.length, 0);
  });

  it('fans a new comment out with originSocketId', async () => {
    const task = await createTask(owner.client, {
      projectId,
      columnId: todoColumnId,
      title: 'Comment target',
    });

    const forMember = collect<CommentEvent>(memberSocket, 'comment:new');
    const forOutsider = collect<CommentEvent>(outsiderSocket, 'comment:new');

    await afterFence([memberSocket, outsiderSocket], async () => {
      const posted = await owner.client.post(
        `/tasks/${task._id}/comments`,
        { body: 'Looks good to me' },
        { 'x-socket-id': ownerSocket.id as string },
      );
      assert.equal(posted.status, 201);
    });

    forMember.stop();
    forOutsider.stop();

    assert.equal(forMember.events.length, 1);
    assert.equal(forMember.events[0].comment.body, 'Looks good to me');
    assert.equal(forMember.events[0].originSocketId, ownerSocket.id);
    assert.equal(forOutsider.events.length, 0);
  });

  it('fans activity entries out to the project room', async () => {
    const forMember = collect<ActivityEvent>(memberSocket, 'activity:new');
    const forOutsider = collect<ActivityEvent>(outsiderSocket, 'activity:new');

    await afterFence([memberSocket, outsiderSocket], async () => {
      await createTask(owner.client, {
        projectId,
        columnId: todoColumnId,
        title: 'Activity trigger',
      });
    });

    forMember.stop();
    forOutsider.stop();

    const created = forMember.events.filter((event) => event.activity.verb === 'created');
    assert.equal(created.length, 1);
    assert.equal(forOutsider.events.length, 0);
  });

  it('delivers notifications to every tab of the recipient and nobody else', async () => {
    // A second tab of the same user, which never joins the project room.
    const secondTab = await connect(api, member.client.accessToken ?? '');

    const forMember = collect<NotificationEvent>(memberSocket, 'notification:new');
    const forSecondTab = collect<NotificationEvent>(secondTab, 'notification:new');
    const forOwner = collect<NotificationEvent>(ownerSocket, 'notification:new');
    const forOutsider = collect<NotificationEvent>(outsiderSocket, 'notification:new');

    await afterFence([memberSocket, secondTab, ownerSocket, outsiderSocket], async () => {
      await createTask(owner.client, {
        projectId,
        columnId: todoColumnId,
        title: 'Assigned task',
        assignees: [member.user._id],
      });
    });

    forMember.stop();
    forSecondTab.stop();
    forOwner.stop();
    forOutsider.stop();
    secondTab.disconnect();

    assert.equal(forMember.events.length, 1);
    assert.equal(forSecondTab.events.length, 1);
    assert.equal(forMember.events[0].notification.type, 'assigned');
    assert.equal(forSecondTab.events[0].notification.type, 'assigned');
    // The actor and a non-member get nothing, with or without the project room.
    assert.equal(forOwner.events.length, 0);
    assert.equal(forOutsider.events.length, 0);
  });

  it('stops delivering after leaving the project room', async () => {
    // The leave handler broadcasts presence only after it has left the room, so
    // seeing that update from the member means the leave is complete.
    const leftBroadcast = waitForEvent(memberSocket, 'presence:update');
    ownerSocket.emit('project:leave', projectId);
    await leftBroadcast;

    const afterLeaving = collect<TaskEvent>(ownerSocket, 'task:created');
    await afterFence([ownerSocket], async () => {
      await createTask(owner.client, {
        projectId,
        columnId: todoColumnId,
        title: 'After leaving',
      });
    });
    afterLeaving.stop();

    assert.equal(afterLeaving.events.length, 0);
  });

  it('tells a removed member, evicts their socket and refuses them afterwards', async () => {
    // The previous test took the owner's socket out of the room; put both back.
    const ownerRejoin = await join(ownerSocket, projectId);
    assert.equal(ownerRejoin.ok, true);
    const memberRejoin = await join(memberSocket, projectId);
    assert.equal(memberRejoin.ok, true);

    const removed = collect<{
      project: { members: { user: { _id: string } }[] };
      removedUserId?: string;
    }>(memberSocket, 'project:members');
    const presenceAfter = collect<{ online: string[] }>(ownerSocket, 'presence:update');
    const leaked = collect<TaskEvent>(memberSocket, 'task:created');

    await afterFence([ownerSocket, memberSocket], async () => {
      const response = await owner.client.request<null>(
        'DELETE',
        `/projects/${projectId}/members/${member.user._id}`,
      );
      assert.equal(response.status, 204);
    });

    removed.stop();
    presenceAfter.stop();
    leaked.stop();

    assert.equal(removed.events.length, 1);
    assert.equal(removed.events[0].removedUserId, member.user._id);
    assert.equal(removed.events[0].project.members.length, 1);

    const latestPresence = presenceAfter.events.at(-1);
    assert.ok(latestPresence, 'eviction must broadcast presence');
    assert.deepEqual(latestPresence.online, [owner.user._id]);

    // Nothing further may reach the evicted socket, proven by the fence.
    assert.equal(leaked.events.length, 0);

    const rejoin = await join(memberSocket, projectId);
    assert.equal(rejoin.ok, false);
    assert.equal(rejoin.error, 'forbidden');

    const board = await member.client.get<{ error: string }>(`/projects/${projectId}`);
    assert.equal(board.status, 403);
    assert.equal(board.body.error, 'forbidden');
  });
});
