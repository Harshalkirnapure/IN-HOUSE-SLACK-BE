"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initIO = initIO;
exports.getIO = getIO;
exports.broadcastProjectMembers = broadcastProjectMembers;
exports.evictUserFromProject = evictUserFromProject;
const socket_io_1 = require("socket.io");
const config_1 = require("../config");
const Project_1 = require("../models/Project");
const Task_1 = require("../models/Task");
const auth_1 = require("./auth");
let io = null;
/** projectId → userId → socket ids (a user may have several tabs open). */
const presence = new Map();
function addPresence(projectId, userId, socketId) {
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
function removePresence(projectId, userId, socketId) {
    const members = presence.get(projectId);
    if (!members)
        return;
    const sockets = members.get(userId);
    if (!sockets)
        return;
    sockets.delete(socketId);
    if (sockets.size === 0)
        members.delete(userId);
    if (members.size === 0)
        presence.delete(projectId);
}
function onlineUsers(projectId) {
    return [...(presence.get(projectId)?.keys() ?? [])];
}
function broadcastPresence(projectId) {
    getIO()
        .to(`project:${projectId}`)
        .emit('presence:update', { projectId, online: onlineUsers(projectId) });
}
async function handleTyping(socket, userId, payload, typing) {
    const taskId = typeof payload === 'object' && payload !== null
        ? payload.taskId
        : undefined;
    if (typeof taskId !== 'string')
        return;
    const task = await Task_1.Task.findById(taskId).select('project').lean();
    if (!task)
        return;
    const room = `project:${String(task.project)}`;
    if (!socket.rooms.has(room))
        return;
    // Sender already shows its own typing state.
    socket.to(room).emit('typing:update', { taskId, userId, typing });
}
function initIO(server) {
    io = new socket_io_1.Server(server, {
        cors: { origin: config_1.config.CLIENT_URL, credentials: true },
    });
    io.use(auth_1.socketAuth);
    io.on('connection', (socket) => {
        const userId = socket.data.userId;
        // Every socket has a personal room for notifications.
        void socket.join(`user:${userId}`);
        socket.on('project:join', (projectId, ack) => {
            void (async () => {
                if (typeof projectId !== 'string') {
                    ack?.({ ok: false, error: 'invalid_project' });
                    return;
                }
                const isMember = await Project_1.Project.exists({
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
        socket.on('project:leave', (projectId) => {
            if (typeof projectId !== 'string')
                return;
            void (async () => {
                removePresence(projectId, userId, socket.id);
                await socket.leave(`project:${projectId}`);
                broadcastPresence(projectId);
            })();
        });
        socket.on('typing:start', (payload) => {
            void handleTyping(socket, userId, payload, true);
        });
        socket.on('typing:stop', (payload) => {
            void handleTyping(socket, userId, payload, false);
        });
        socket.on('disconnect', () => {
            for (const [projectId, members] of [...presence.entries()]) {
                for (const [memberId, sockets] of [...members.entries()]) {
                    if (!sockets.has(socket.id))
                        continue;
                    removePresence(projectId, memberId, socket.id);
                    broadcastPresence(projectId);
                }
            }
        });
    });
    return io;
}
function getIO() {
    if (!io) {
        throw new Error('Socket.IO has not been initialised');
    }
    return io;
}
/**
 * Tells the project room what its member list is now. `removedUserId` lets the
 * removed tab learn it has lost access before its sockets are evicted.
 */
function broadcastProjectMembers(project, removedUserId) {
    getIO()
        .to(`project:${String(project._id)}`)
        .emit('project:members', { project, removedUserId });
}
/**
 * Takes a user's live sockets out of a project room and its presence. A socket
 * that is not in the room is not in presence either, so nothing else is needed.
 */
function evictUserFromProject(projectId, userId) {
    const sockets = presence.get(projectId)?.get(userId);
    if (!sockets || sockets.size === 0)
        return;
    for (const socketId of [...sockets]) {
        void getIO().sockets.sockets.get(socketId)?.leave(`project:${projectId}`);
        removePresence(projectId, userId, socketId);
    }
    broadcastPresence(projectId);
}
//# sourceMappingURL=io.js.map