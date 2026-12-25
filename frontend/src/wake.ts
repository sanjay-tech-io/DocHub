/**
 * A sleeping free server takes up to a minute to answer its first request. Until the API has
 * answered once, this notices a read that is slow or fails the way a waking server does, so the
 * app can say so (components/ServerWake.tsx) instead of showing an error.
 */
export const SLOW_AFTER_MS = 5_000;
const WAKING_STATUSES = [502, 503, 504];

let reached = false;
let waking = false;
const listeners = new Set<() => void>();
// Read through a function: it can change while a request is waiting.
const answered = (): boolean => reached;

function setWaking(next: boolean): void {
  if (waking === next) return;
  waking = next;
  for (const listener of listeners) listener();
}

export const isWaking = (): boolean => waking;

export function subscribeWake(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** For tests: forget that the server was ever reached. */
export function resetWake(): void {
  reached = false;
  setWaking(false);
}

/** Cancelled by the app (for example on leaving the page), as opposed to timed out or failed. */
const cancelled = (signal: AbortSignal | null | undefined): boolean =>
  signal?.aborted === true &&
  (signal.reason as { name?: string } | undefined)?.name !== 'TimeoutError';

/** `fetch`, watched while the server has not answered yet. Only reads are watched. */
export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (reached || (init.method ?? 'GET') !== 'GET') return fetch(url, init);
  const slow = setTimeout(() => {
    if (!answered()) setWaking(true);
  }, SLOW_AFTER_MS);
  try {
    const response = await fetch(url, init);
    if (!WAKING_STATUSES.includes(response.status)) {
      reached = true;
      setWaking(false);
    } else if (!answered()) setWaking(true);
    return response;
  } catch (error) {
    if (!answered() && !cancelled(init.signal)) setWaking(true);
    throw error;
  } finally {
    clearTimeout(slow);
  }
}
