"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.handleGithubEvent = handleGithubEvent;
/**
 * Extension point for the v2 GitHub integration. Intentionally a no-op today.
 */
async function handleGithubEvent(_context) {
    // TODO (v2): map push/PR events to tasks and activity entries.
    return null;
}
//# sourceMappingURL=githubWebhook.js.map