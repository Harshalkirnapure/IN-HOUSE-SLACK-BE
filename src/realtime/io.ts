import type { Server as HttpServer } from 'node:http';

import { Server, type Socket } from 'socket.io';

import { config } from '../config';
import { Project } from '../models/Project';
import { Task } from '../models/Task';
import { socketAuth } from './auth';

let io: Server | null = null;

/** projectId → userId → socket ids (a user may have several tabs open). */
const presence = new Map<string, Map<string, Set<string>>>();

function addPresence(projectId: string, userId: string, socketId: string): void {
  let members = presence.get(projectId);
  if (!members) {
    members = new Map();
    presence.set(projectId, members);
  }

  let sockets = members.get(userId);
  if (!sockets) {
    sockets = new Set();
    members.set(userId, sockets);
  }

  sockets.add(socketId);
}

function removePresence(projectId: string, userId: string, socketId: string): void {
  const members = presence.get(projectId);
  if (!members) return;

  const sockets = members.get(userId);
  if (!sockets) return;

  sockets.delete(socketId);
  if (sockets.size === 0) members.delete(userId);
  if (members.size === 0) presence.delete(projectId);
}

function onlineUsers(projectId: string): string[] {
  return [...(presence.get(projectId)?.keys() ?? [])];
}

function broadcastPresence(projectId: string): void {
  getIO()
    .to(`project:${projectId}`)
    .emit('presence:update', { projectId, online: onlineUsers(projectId) });
}

async function handleTyping(
  socket: Socket,
  userId: string,
  payload: unknown,
  typing: boolean,
): Promise<void> {
  const taskId =
    typeof payload === 'object' && payload !== null
      ? (payload as { taskId?: unknown }).taskId
      : undefined;

  if (typeof taskId !== 'string') return;

  const task = await Task.findById(taskId).select('project').lean();
  if (!task) return;

  const room = `project:${String(task.project)}`;
  if (!socket.rooms.has(room)) return;

  // Sender already shows its own typing state.
  socket.to(room).emit('typing:update', { taskId, userId, typing });
}

export function initIO(server: HttpServer): Server {
  io = new Server(server, {
    cors: { origin: config.CLIENT_URL, credentials: true },
  });

  io.use(socketAuth);

  io.on('connection', (socket) => {
    const userId = socket.data.userId as string;

    // Every socket has a personal room for notifications.
    void socket.join(`user:${userId}`);

    socket.on('project:join', (projectId: unknown, ack?: (result: unknown) => void) => {
      void (async () => {
        if (typeof projectId !== 'string') {
          ack?.({ ok: false, error: 'invalid_project' });
          return;
        }

        const isMember = await Project.exists({
          _id: projectId,
          'members.user': userId,
        });

        if (!isMember) {
          ack?.({ ok: false, error: 'forbidden' });
          return;
        }

        await socket.join(`project:${projectId}`);
        addPresence(projectId, userId, socket.id);
        broadcastPresence(projectId);
        ack?.({ ok: true, online: onlineUsers(projectId) });
      })().catch(() => ack?.({ ok: false, error: 'join_failed' }));
    });

    socket.on('project:leave', (projectId: unknown) => {
      if (typeof projectId !== 'string') return;

      void (async () => {
        removePresence(projectId, userId, socket.id);
        await socket.leave(`project:${projectId}`);
        broadcastPresence(projectId);
      })();
    });

    socket.on('typing:start', (payload: unknown) => {
      void handleTyping(socket, userId, payload, true);
    });

    socket.on('typing:stop', (payload: unknown) => {
      void handleTyping(socket, userId, payload, false);
    });

    socket.on('disconnect', () => {
      for (const [projectId, members] of [...presence.entries()]) {
        for (const [memberId, sockets] of [...members.entries()]) {
          if (!sockets.has(socket.id)) continue;
          removePresence(projectId, memberId, socket.id);
          broadcastPresence(projectId);
        }
      }
    });
  });

  return io;
}

export function getIO(): Server {
  if (!io) {
    throw new Error('Socket.IO has not been initialised');
  }
  return io;
}

/**
 * Tells the project room what its member list is now. `removedUserId` lets the
 * removed tab learn it has lost access before its sockets are evicted.
 */
export function broadcastProjectMembers(project: { _id: unknown }, removedUserId?: string): void {
  getIO()
    .to(`project:${String(project._id)}`)
    .emit('project:members', { project, removedUserId });
}

/**
 * Takes a user's live sockets out of a project room and its presence. A socket
 * that is not in the room is not in presence either, so nothing else is needed.
 */
export function evictUserFromProject(projectId: string, userId: string): void {
  const sockets = presence.get(projectId)?.get(userId);
  if (!sockets || sockets.size === 0) return;

  for (const socketId of [...sockets]) {
    void getIO().sockets.sockets.get(socketId)?.leave(`project:${projectId}`);
    removePresence(projectId, userId, socketId);
  }

  broadcastPresence(projectId);
}
