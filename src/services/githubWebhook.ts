// TODO (v2): translate GitHub webhook payloads into TeamFlow activity events.
export interface GithubEventContext {
  event: string;
  deliveryId: string;
  payload: unknown;
}

/**
 * Extension point for the v2 GitHub integration. Intentionally a no-op today.
 */
export async function handleGithubEvent(_context: GithubEventContext): Promise<null> {
  // TODO (v2): map push/PR events to tasks and activity entries.
  return null;
}
