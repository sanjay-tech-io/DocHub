const WINDOW_MS = 15 * 60_000;
const CLIENT_LIMIT = 5;
// Many users can share the address a proxy saw (every Vercel visitor on one edge node), so this
// one only blocks at a rate no human reaches.
const PEER_LIMIT = 50;
const GLOBAL_WINDOW_MS = 5 * 60_000;
const MAX_DELAY_MS = 2_000;
const MAX_KEYS = 10_000;

export interface LoginDecision {
  /** Seconds until the caller may try again; 0 when allowed. */
  retryAfterSeconds: number;
  /** Extra wait to apply before checking the password. */
  delayMs: number;
}

/**
 * Failed-login counters, in memory (one instance in v1).
 * Blocks per client address and, at a far higher threshold, per proxy-seen address.
 * Failures across all callers only slow every attempt down a little. They never lock anyone
 * out, so nobody can lock the admin out by guessing wrongly on purpose.
 */
export function createLoginLimiter(now: () => number = Date.now) {
  const byClient = new Map<string, number[]>();
  const byPeer = new Map<string, number[]>();
  let global: number[] = [];

  const recent = (list: number[] | undefined, window: number): number[] =>
    (list ?? []).filter((time) => now() - time < window);

  function blockedFor(list: number[], limit: number): number {
    if (list.length < limit) return 0;
    const oldestCounted = list[list.length - limit] ?? now();
    return Math.max(1, Math.ceil((oldestCounted + WINDOW_MS - now()) / 1000));
  }

  function remember(map: Map<string, number[]>, key: string, list: number[]): void {
    if (list.length === 0) map.delete(key);
    else map.set(key, list);
    // Bound memory: forget the oldest keys if someone sprays addresses.
    while (map.size > MAX_KEYS) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
  }

  return {
    check(client: string, peer: string): LoginDecision {
      global = recent(global, GLOBAL_WINDOW_MS);
      const clientList = recent(byClient.get(client), WINDOW_MS);
      const peerList = recent(byPeer.get(peer), WINDOW_MS);
      remember(byClient, client, clientList);
      remember(byPeer, peer, peerList);
      const retryAfterSeconds = Math.max(
        blockedFor(clientList, CLIENT_LIMIT),
        blockedFor(peerList, PEER_LIMIT),
      );
      const delayMs = Math.min(MAX_DELAY_MS, Math.max(0, global.length - CLIENT_LIMIT) * 100);
      return { retryAfterSeconds, delayMs };
    },
    recordFailure(client: string, peer: string): void {
      const time = now();
      global.push(time);
      remember(byClient, client, [...recent(byClient.get(client), WINDOW_MS), time]);
      remember(byPeer, peer, [...recent(byPeer.get(peer), WINDOW_MS), time]);
    },
    recordSuccess(client: string): void {
      byClient.delete(client);
    },
  };
}

export type LoginLimiter = ReturnType<typeof createLoginLimiter>;
