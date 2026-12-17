import { describe, expect, it } from 'vitest';
import { createDailyProvider } from '../src/modules/video/daily.provider.js';
import { VideoProviderError } from '../src/modules/video/provider.js';

interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
}

/** A scripted stand-in for fetch: answers are taken in order, every call is recorded. */
function script(answers: (Response | Error)[]) {
  const calls: Call[] = [];
  const fetchImpl = ((url: string, init: RequestInit) => {
    calls.push({
      method: init.method ?? 'GET',
      url,
      headers: init.headers as Record<string, string>,
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as Call['body']) : null,
    });
    const answer = answers.shift();
    if (!answer) throw new Error('unexpected call');
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const KEY = 'daily-secret-key-123';
const room = { name: 's-abc', url: 'https://shop.daily.co/s-abc' };
const input = {
  name: 's-abc',
  notBefore: new Date('2027-01-01T10:00:00Z'),
  expiresAt: new Date('2027-01-01T11:00:00Z'),
  maxParticipants: 2,
};

describe('Daily adapter', () => {
  it('creates a private two-person room with unix-second times and no recording', async () => {
    const { calls, fetchImpl } = script([json(404, { error: 'not-found' }), json(200, room)]);
    const daily = createDailyProvider({ apiKey: KEY, domain: 'shop', fetchImpl });
    expect(await daily.createRoom(input)).toEqual(room);

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET https://api.daily.co/v1/rooms/s-abc',
      'POST https://api.daily.co/v1/rooms',
    ]);
    expect(calls[1]?.headers['authorization']).toBe(`Bearer ${KEY}`);
    expect(calls[1]?.body).toEqual({
      name: 's-abc',
      privacy: 'private',
      properties: { nbf: 1_798_797_600, exp: 1_798_801_200, max_participants: 2 },
    });
    expect(JSON.stringify(calls[1]?.body)).not.toContain('recording');
  });

  it('returns the room that already exists instead of creating a second one', async () => {
    const { calls, fetchImpl } = script([json(200, room)]);
    const daily = createDailyProvider({ apiKey: KEY, domain: 'shop', fetchImpl });
    expect(await daily.createRoom(input)).toEqual(room);
    expect(calls).toHaveLength(1);
  });

  it('looks again when creating answers 400, which can mean the name was taken a moment ago', async () => {
    const { fetchImpl } = script([
      json(404, {}),
      json(400, { error: 'invalid-request-error' }),
      json(200, room),
    ]);
    const daily = createDailyProvider({ apiKey: KEY, domain: 'shop', fetchImpl });
    expect(await daily.createRoom(input)).toEqual(room);
  });

  it('refuses a room on any other domain', async () => {
    const { fetchImpl } = script([json(200, { name: 's-abc', url: 'https://evil.example/s-abc' })]);
    const daily = createDailyProvider({ apiKey: KEY, domain: 'shop', fetchImpl });
    await expect(daily.createRoom(input)).rejects.toBeInstanceOf(VideoProviderError);
  });

  it('marks server errors, rate limits and timeouts as retryable, and a bad request as not', async () => {
    const attempt = async (answer: Response | Error) => {
      const { fetchImpl } = script([json(404, {}), answer]);
      const daily = createDailyProvider({ apiKey: KEY, domain: 'shop', fetchImpl });
      return daily.createRoom(input).catch((error: unknown) => error);
    };
    for (const answer of [
      json(500, {}),
      json(429, { error: 'rate-limit-error' }),
      new Error('timeout'),
    ]) {
      const error = await attempt(answer);
      expect(error).toBeInstanceOf(VideoProviderError);
      expect((error as VideoProviderError).retryable).toBe(true);
    }
    // 400 triggers one more lookup (which finds nothing here) and then fails for good.
    const { fetchImpl } = script([json(404, {}), json(400, { info: 'bad' }), json(404, {})]);
    const daily = createDailyProvider({ apiKey: KEY, domain: 'shop', fetchImpl });
    const error = await daily.createRoom(input).catch((e: unknown) => e);
    expect((error as VideoProviderError).retryable).toBe(false);
    const unauthorised = await attempt(json(401, { error: 'authentication-error' }));
    expect((unauthorised as VideoProviderError).retryable).toBe(false);
  });

  it('never puts the API key in an error', async () => {
    const { fetchImpl } = script([new Error(`connect failed for Bearer ${KEY}`)]);
    const daily = createDailyProvider({ apiKey: KEY, domain: 'shop', fetchImpl });
    const error = (await daily.createRoom(input).catch((e: unknown) => e)) as Error;
    expect(error.message).not.toContain(KEY);
  });

  it('times out a call that never answers', async () => {
    const fetchImpl = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          reject(new Error('aborted'));
        });
      })) as typeof fetch;
    const daily = createDailyProvider({ apiKey: KEY, domain: 'shop', fetchImpl, timeoutMs: 20 });
    const error = (await daily.createRoom(input).catch((e: unknown) => e)) as VideoProviderError;
    expect(error).toBeInstanceOf(VideoProviderError);
    expect(error.retryable).toBe(true);
  });

  it('deletes a room, and counts a missing room as deleted', async () => {
    for (const answer of [json(200, { deleted: true, name: 's-abc' }), json(404, {})]) {
      const { calls, fetchImpl } = script([answer]);
      const daily = createDailyProvider({ apiKey: KEY, domain: 'shop', fetchImpl });
      await daily.deleteRoom('s-abc');
      expect(calls[0]).toMatchObject({
        method: 'DELETE',
        url: 'https://api.daily.co/v1/rooms/s-abc',
      });
    }
    // A 400 whose follow-up lookup finds nothing also means the room is gone.
    const gone = script([json(400, { error: 'x' }), json(404, {})]);
    await createDailyProvider({
      apiKey: KEY,
      domain: 'shop',
      fetchImpl: gone.fetchImpl,
    }).deleteRoom('s-abc');
    const down = script([json(500, {})]);
    await expect(
      createDailyProvider({ apiKey: KEY, domain: 'shop', fetchImpl: down.fetchImpl }).deleteRoom(
        's-abc',
      ),
    ).rejects.toBeInstanceOf(VideoProviderError);
  });

  it('asks for a short meeting token tied to one room and one role', async () => {
    const { calls, fetchImpl } = script([
      json(200, { token: 'jwt-token' }),
      json(200, { token: 'jwt-2' }),
    ]);
    const daily = createDailyProvider({ apiKey: KEY, domain: 'shop', fetchImpl });
    const base = { roomName: 's-abc', notBefore: input.notBefore, expiresAt: input.expiresAt };
    expect(await daily.createMeetingToken({ ...base, role: 'buyer' })).toBe('jwt-token');
    await daily.createMeetingToken({ ...base, role: 'seller' });

    expect(calls[0]?.url).toBe('https://api.daily.co/v1/meeting-tokens');
    expect(calls[0]?.body).toEqual({
      properties: {
        room_name: 's-abc',
        is_owner: false,
        user_id: 'buyer',
        nbf: 1_798_797_600,
        exp: 1_798_801_200,
        eject_at_token_exp: true,
      },
    });
    expect(calls[1]?.body).toMatchObject({ properties: { is_owner: true, user_id: 'seller' } });
  });

  it('refuses an answer without a token', async () => {
    const { fetchImpl } = script([json(200, {})]);
    const daily = createDailyProvider({ apiKey: KEY, domain: 'shop', fetchImpl });
    await expect(
      daily.createMeetingToken({ roomName: 's-abc', role: 'buyer', ...input }),
    ).rejects.toBeInstanceOf(VideoProviderError);
  });
});
