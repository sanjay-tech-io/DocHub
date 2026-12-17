import { VideoProviderError, type VideoProvider } from './provider.js';

/**
 * Daily.co adapter. Facts below come from docs.daily.co (read 17 December 2026):
 *  - base URL https://api.daily.co/v1, header "Authorization: Bearer <key>"
 *  - POST /rooms {name, privacy, properties:{nbf, exp, max_participants}}; nbf and exp are unix
 *    seconds; GET /rooms/{name}; DELETE /rooms/{name} -> {"deleted":true,"name":...}
 *  - POST /meeting-tokens {properties:{room_name, is_owner, user_id, nbf, exp, eject_at_token_exp}}
 *    -> {"token": ...}
 * Not confirmed by the docs, so the code does not depend on them: the answer to creating a room
 * whose name exists (we GET first and GET again after a failure), and the answer to deleting a
 * room that is gone (404 is accepted, and so is a following GET that finds nothing).
 */
export interface DailyOptions {
  apiKey: string;
  /** Subdomain only, e.g. "mycompany". */
  domain: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const BASE = 'https://api.daily.co/v1';

interface Reply {
  status: number;
  body: Record<string, unknown> | null;
}

export function createDailyProvider(options: DailyOptions): VideoProvider {
  const doFetch = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8_000;

  async function call(method: string, path: string, body?: unknown): Promise<Reply> {
    let response: Response;
    try {
      response = await doFetch(`${BASE}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${options.apiKey}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      // Timeout or network failure. The message never contains the key.
      throw new VideoProviderError('the video provider did not answer', true);
    }
    const parsed: unknown = await response.json().catch(() => null);
    return {
      status: response.status,
      body:
        typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null,
    };
  }

  /** 5xx, 429 and 408 can succeed later; other 4xx are our mistake and will not. */
  function fail(action: string, reply: Reply): never {
    const retryable = reply.status >= 500 || reply.status === 429 || reply.status === 408;
    const info = typeof reply.body?.['info'] === 'string' ? `: ${reply.body['info']}` : '';
    throw new VideoProviderError(
      `${action} failed (HTTP ${String(reply.status)})${info}`,
      retryable,
    );
  }

  function roomFrom(reply: Reply): { name: string; url: string } | null {
    const name = reply.body?.['name'];
    const url = reply.body?.['url'];
    if (typeof name !== 'string' || typeof url !== 'string') return null;
    // Only a room on our own Daily domain is ever handed to a browser.
    if (!URL.canParse(url) || new URL(url).hostname !== `${options.domain}.daily.co`) return null;
    return { name, url };
  }

  const seconds = (date: Date): number => Math.floor(date.getTime() / 1000);

  return {
    async createRoom(input) {
      // Look first, so repeating the call (after a crash or a timeout) finds the room we made.
      const existing = await call('GET', `/rooms/${encodeURIComponent(input.name)}`);
      if (existing.status === 200) {
        const room = roomFrom(existing);
        if (room) return room;
      } else if (existing.status !== 404) {
        fail('looking up the room', existing);
      }

      const created = await call('POST', '/rooms', {
        name: input.name,
        privacy: 'private',
        properties: {
          nbf: seconds(input.notBefore),
          exp: seconds(input.expiresAt),
          max_participants: input.maxParticipants,
          // Recording is left off on purpose; this product never records.
        },
      });
      if (created.status === 200) {
        const room = roomFrom(created);
        if (room) return room;
        throw new VideoProviderError('the video provider sent an unexpected answer', true);
      }
      // A 400 may mean "name already exists" (a parallel attempt won). Look once more.
      if (created.status === 400) {
        const again = await call('GET', `/rooms/${encodeURIComponent(input.name)}`);
        const room = again.status === 200 ? roomFrom(again) : null;
        if (room) return room;
      }
      return fail('creating the room', created);
    },

    async deleteRoom(roomName) {
      const reply = await call('DELETE', `/rooms/${encodeURIComponent(roomName)}`);
      if (reply.status === 200 || reply.status === 404) return;
      if (reply.status === 400) {
        // The docs do not say what a missing room answers. If a lookup finds nothing, it is gone.
        const check = await call('GET', `/rooms/${encodeURIComponent(roomName)}`);
        if (check.status === 404) return;
      }
      fail('deleting the room', reply);
    },

    async createMeetingToken(input) {
      const reply = await call('POST', '/meeting-tokens', {
        properties: {
          room_name: input.roomName,
          is_owner: input.role === 'seller',
          user_id: input.role,
          nbf: seconds(input.notBefore),
          exp: seconds(input.expiresAt),
          eject_at_token_exp: true,
        },
      });
      const token = reply.body?.['token'];
      if (reply.status === 200 && typeof token === 'string') return token;
      return fail('creating a meeting token', reply);
    },
  };
}
