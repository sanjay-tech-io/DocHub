import { isIP } from 'node:net';

export interface ClientAddress {
  /** The address of the user, counted from the right of X-Forwarded-For. */
  client: string;
  /** The address our nearest proxy saw. Cannot be forged: our own proxy wrote it. */
  peer: string;
}

interface RequestLike {
  headers: Record<string, string | string[] | undefined>;
  socket: { remoteAddress?: string | undefined };
}

function clean(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim().replace(/^::ffff:/i, '');
  return isIP(trimmed) ? trimmed : undefined;
}

/**
 * Reads the caller's address without trusting what the caller wrote. Every proxy appends the
 * address it saw to the END of X-Forwarded-For, so a forged value can only sit to the left.
 * `hops` is how many of our own proxies append (Render: 1, Vercel then Render: 2); the entry
 * `hops` places from the right is the one the outermost of them recorded.
 *
 * Without a trusted proxy the header is ignored and the socket address is used.
 */
export function resolveClientAddress(
  request: RequestLike,
  options: { behindProxy: boolean; hops: number },
): ClientAddress {
  const socket = clean(request.socket.remoteAddress) ?? 'unknown';
  if (!options.behindProxy) return { client: socket, peer: socket };

  const header = request.headers['x-forwarded-for'];
  const raw = Array.isArray(header) ? header.join(',') : (header ?? '');
  const entries = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');

  const peer = clean(entries.at(-1)) ?? socket;
  // Fewer entries than proxies means the chain is not what we configured: do not guess.
  const client = entries.length >= options.hops ? clean(entries.at(-options.hops)) : undefined;
  return { client: client ?? peer, peer };
}
