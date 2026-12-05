"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireAuth = requireAuth;
exports.requireUserId = requireUserId;
exports.assertProjectMember = assertProjectMember;
exports.assertProjectRole = assertProjectRole;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const shared_1 = require("@teamflow/shared");
const config_1 = require("../config");
const error_1 = require("./error");
const Project_1 = require("../models/Project");
function unauthorized(res) {
    res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
}
function requireAuth(req, res, next) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
        unauthorized(res);
        return;
    }
    const token = header.slice('Bearer '.length).trim();
    try {
        const payload = jsonwebtoken_1.default.verify(token, config_1.config.JWT_SECRET);
        if (typeof payload === 'string' || !payload.sub) {
            unauthorized(res);
            return;
        }
        req.userId = payload.sub;
        next();
    }
    catch {
        unauthorized(res);
    }
}
/** Returns the authenticated user id or throws; for use inside handlers. */
function requireUserId(req) {
    if (!req.userId) {
        throw new error_1.HttpError(401, 'unauthorized', 'Authentication required');
    }
    return req.userId;
}
/**
 * Loads the project only when the user is one of its members. Non-members get
 * the same 403 as a missing project so ids cannot be probed.
 */
async function assertProjectMember(userId, projectId) {
    if (!userId) {
        throw new error_1.HttpError(401, 'unauthorized', 'Authentication required');
    }
    const project = await Project_1.Project.findOne({ _id: projectId, 'members.user': userId });
    if (!project) {
        throw new error_1.HttpError(403, 'forbidden', 'You are not a member of this project');
    }
    return project;
}
/**
 * Loads the project only when the user is an owner or admin of it.
 *
 * A non-member gets the same 403 as `assertProjectMember` so ids cannot be
 * probed; a member who is simply not allowed gets `role_required`, which says
 * the action is restricted, because they can already see the project.
 */
async function assertProjectRole(userId, projectId) {
    const project = await assertProjectMember(userId, projectId);
    if (!(0, shared_1.canManageProject)(project.members, userId)) {
        throw new error_1.HttpError(403, shared_1.ROLE_REQUIRED, 'Only an owner or admin can do that');
    }
    return project;
}
//# sourceMappingURL=auth.js.map