const TTL_MS = 60_000;

const seen = new Map<string, number>();

function prune(now: number): void {
  for (const [key, at] of seen) {
    if (now - at > TTL_MS) seen.delete(key);
  }
}

export function isDuplicate(clientMutationId?: string): boolean {
  if (!clientMutationId) return false;

  const now = Date.now();
  prune(now);

  const at = seen.get(clientMutationId);
  return at !== undefined && now - at <= TTL_MS;
}

export function markSeen(clientMutationId?: string): void {
  if (!clientMutationId) return;
  seen.set(clientMutationId, Date.now());
}
