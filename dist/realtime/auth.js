"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.socketAuth = socketAuth;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const config_1 = require("../config");
const User_1 = require("../models/User");
/** Verifies the access token sent in the handshake and stores the user id. */
async function socketAuth(socket, next) {
    try {
        const auth = socket.handshake.auth;
        const token = auth?.token;
        if (typeof token !== 'string' || token.length === 0) {
            next(new Error('unauthorized'));
            return;
        }
        const payload = jsonwebtoken_1.default.verify(token, config_1.config.JWT_SECRET);
        if (typeof payload === 'string' || !payload.sub) {
            next(new Error('unauthorized'));
            return;
        }
        const exists = await User_1.User.exists({ _id: payload.sub });
        if (!exists) {
            next(new Error('unauthorized'));
            return;
        }
        socket.data.userId = payload.sub;
        next();
    }
    catch {
        next(new Error('unauthorized'));
    }
}
//# sourceMappingURL=auth.js.map