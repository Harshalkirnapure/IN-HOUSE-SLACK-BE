"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.refreshTokenState = refreshTokenState;
const express_1 = require("express");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const shared_1 = require("@teamflow/shared");
const config_1 = require("../config");
const auth_1 = require("../middleware/auth");
const error_1 = require("../middleware/error");
const rateLimit_1 = require("../middleware/rateLimit");
const validate_1 = require("../middleware/validate");
const User_1 = require("../models/User");
const passwordReset_1 = require("../services/passwordReset");
const router = (0, express_1.Router)();
// Credential endpoints are the brute-force surface: rate limited per IP.
router.use((0, rateLimit_1.rateLimit)({ windowMs: 60_000, max: config_1.config.AUTH_RATE_MAX }));
const REFRESH_COOKIE = 'tf_refresh';
const REFRESH_COOKIE_PATH = '/api/auth';
const REFRESH_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
function signAccessToken(userId) {
    // Config values are validated duration strings ("15m", "7d"); the cast is the
    // one interop point with jsonwebtoken's ms-typed expiresIn.
    const options = {
        expiresIn: config_1.config.ACCESS_TOKEN_TTL,
    };
    return jsonwebtoken_1.default.sign({ sub: userId }, config_1.config.JWT_SECRET, options);
}
function signRefreshToken(userId, version) {
    const options = {
        expiresIn: config_1.config.REFRESH_TOKEN_TTL,
    };
    return jsonwebtoken_1.default.sign({ sub: userId, ver: version }, config_1.config.JWT_REFRESH_SECRET, options);
}
function setRefreshCookie(res, token) {
    res.cookie(REFRESH_COOKIE, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config_1.config.NODE_ENV === 'production',
        path: REFRESH_COOKIE_PATH,
        maxAge: REFRESH_COOKIE_MAX_AGE_MS,
    });
}
function clearRefreshCookie(res) {
    res.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
}
function readRefreshToken(cookies) {
    if (typeof cookies !== 'object' || cookies === null)
        return null;
    const token = cookies[REFRESH_COOKIE];
    return typeof token === 'string' && token.length > 0 ? token : null;
}
function verifyRefreshToken(token) {
    try {
        const payload = jsonwebtoken_1.default.verify(token, config_1.config.JWT_REFRESH_SECRET);
        if (typeof payload === 'string')
            return null;
        return payload;
    }
    catch {
        return null;
    }
}
/**
 * Register. Returns the new user plus an access token and sets the rotating
 * refresh cookie.
 */
router.post('/register', (0, validate_1.validate)(shared_1.registerSchema), (0, error_1.asyncHandler)(async (req, res) => {
    const { email, password, name } = req.body;
    const existing = await User_1.User.findOne({ email });
    if (existing) {
        throw new error_1.HttpError(409, 'email_taken', 'An account with this email already exists');
    }
    // The model's pre-save hook hashes passwordHash.
    const user = await User_1.User.create({ email, passwordHash: password, name });
    setRefreshCookie(res, signRefreshToken(user.id, user.refreshTokenVersion));
    res.status(201).json({ user, accessToken: signAccessToken(user.id) });
}));
/** Email + password login. */
router.post('/login', (0, validate_1.validate)(shared_1.loginSchema), (0, error_1.asyncHandler)(async (req, res) => {
    const { email, password } = req.body;
    const user = await User_1.User.findOne({ email });
    const passwordMatches = user ? await user.comparePassword(password) : false;
    if (!user || !passwordMatches) {
        throw new error_1.HttpError(401, 'invalid_credentials', 'Email or password is incorrect');
    }
    setRefreshCookie(res, signRefreshToken(user.id, user.refreshTokenVersion));
    res.json({ user, accessToken: signAccessToken(user.id) });
}));
/**
 * Classifies a presented refresh-token version. The current version is accepted
 * and rotates; the version it just replaced is accepted only inside the grace
 * window, which covers several tabs presenting the same cookie at once. Older
 * versions are stale, as is anything presented after the window closes.
 */
function refreshTokenState(currentVersion, graceUntil, presentedVersion, now = Date.now()) {
    if (presentedVersion === currentVersion)
        return 'current';
    if (presentedVersion + 1 !== currentVersion)
        return 'stale';
    return graceUntil && graceUntil.getTime() > now ? 'grace' : 'stale';
}
/**
 * Rotate the refresh token. A tab that loses the rotation race gets a new cookie
 * carrying the version the winner produced, so both tabs end up in sync instead
 * of one of them being signed out. The grace window is opened once, by the
 * rotation itself, and never extended by the losing side.
 */
router.post('/refresh', (0, error_1.asyncHandler)(async (req, res) => {
    const token = readRefreshToken(req.cookies);
    if (!token) {
        throw new error_1.HttpError(401, 'invalid_refresh', 'Refresh token missing');
    }
    const payload = verifyRefreshToken(token);
    if (!payload?.sub || typeof payload.ver !== 'number') {
        clearRefreshCookie(res);
        throw new error_1.HttpError(401, 'invalid_refresh', 'Refresh token is invalid');
    }
    const user = await User_1.User.findById(payload.sub);
    if (!user) {
        clearRefreshCookie(res);
        throw new error_1.HttpError(401, 'invalid_refresh', 'Refresh token is no longer valid');
    }
    const state = refreshTokenState(user.refreshTokenVersion, user.refreshGraceUntil, payload.ver);
    if (state === 'stale') {
        clearRefreshCookie(res);
        throw new error_1.HttpError(401, 'invalid_refresh', 'Refresh token is no longer valid');
    }
    if (state === 'current') {
        user.refreshTokenVersion += 1;
        user.refreshGraceUntil = new Date(Date.now() + config_1.config.REFRESH_GRACE_MS);
        await user.save();
    }
    setRefreshCookie(res, signRefreshToken(user.id, user.refreshTokenVersion));
    res.json({ accessToken: signAccessToken(user.id) });
}));
/** Logout clears the cookie and invalidates outstanding refresh tokens. */
router.post('/logout', (0, error_1.asyncHandler)(async (req, res) => {
    const token = readRefreshToken(req.cookies);
    if (token) {
        const payload = verifyRefreshToken(token);
        if (payload?.sub) {
            const user = await User_1.User.findById(payload.sub);
            if (user) {
                user.refreshTokenVersion += 1;
                // Logging out must not be undone by the concurrent-refresh grace window.
                user.refreshGraceUntil = null;
                await user.save();
            }
        }
    }
    clearRefreshCookie(res);
    res.status(204).end();
}));
/** Current user for the presented access token. */
router.get('/me', auth_1.requireAuth, (0, error_1.asyncHandler)(async (req, res) => {
    const user = await User_1.User.findById(req.userId);
    if (!user) {
        throw new error_1.HttpError(401, 'unauthorized', 'Account no longer exists');
    }
    res.json({ user });
}));
/**
 * Redeem an owner-issued reset token. The claim is atomic, so a token works
 * exactly once even if two requests present it at the same moment, and every
 * session the account had is dropped along with the new password.
 */
router.post('/reset-password', (0, validate_1.validate)(shared_1.passwordResetRedeemSchema), (0, error_1.asyncHandler)(async (req, res) => {
    const { token, password } = req.body;
    const userId = await (0, passwordReset_1.claimPasswordReset)(token);
    if (!userId) {
        throw new error_1.HttpError(400, 'invalid_reset_token', 'That reset token is invalid or expired');
    }
    const user = await User_1.User.findById(userId);
    if (!user) {
        throw new error_1.HttpError(400, 'invalid_reset_token', 'That reset token is invalid or expired');
    }
    // Assigning the plain text lets the model hook hash it on save.
    user.passwordHash = password;
    await user.save();
    await (0, passwordReset_1.endUserSessions)(user._id);
    await (0, passwordReset_1.clearPasswordResets)(user._id);
    clearRefreshCookie(res);
    res.status(204).end();
}));
exports.default = router;
//# sourceMappingURL=auth.js.map