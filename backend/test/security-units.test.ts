import { describe, expect, it } from 'vitest';
import { resolveClientAddress } from '../src/lib/client-ip.js';
import { assertBucketEnvironment } from '../src/lib/object-storage.js';
import { createLoginLimiter } from '../src/modules/auth/login-limiter.js';
import { hashPassword, verifyPassword } from '../src/modules/auth/password.js';
import {
  PREVIEW_CACHE_SECONDS,
  previewSigning,
  remainingValiditySeconds,
} from '../src/modules/documents/preview-url.js';
import {
  CONVERSION_TIMEOUT_MS,
  RENDER_TIMEOUT_MS,
  STALE_AFTER_SECONDS,
} from '../src/modules/previews/preview.worker.js';
import { createFakeStorage } from './helpers/storage.js';

const request = (xff: string | undefined, remote = '10.0.0.5') => ({
  headers: xff === undefined ? {} : { 'x-forwarded-for': xff },
  socket: { remoteAddress: remote },
});

describe('client address', () => {
  it('ignores X-Forwarded-For when no proxy is trusted', () => {
    expect(
      resolveClientAddress(request('6.6.6.6', '1.2.3.4'), { behindProxy: false, hops: 1 }),
    ).toEqual({
      client: '1.2.3.4',
      peer: '1.2.3.4',
    });
  });

  it('reads the entry our own proxy wrote, not what the caller sent', () => {
    // Caller forged "6.6.6.6"; Render appended the real address.
    const direct = resolveClientAddress(request('6.6.6.6, 203.0.113.9'), {
      behindProxy: true,
      hops: 1,
    });
    expect(direct.client).toBe('203.0.113.9');
  });

  it('counts two hops behind Vercel and Render', () => {
    // Vercel replaced the header with the visitor's address, Render appended Vercel's.
    const viaVercel = resolveClientAddress(request('203.0.113.9, 76.76.21.1'), {
      behindProxy: true,
      hops: 2,
    });
    expect(viaVercel).toEqual({ client: '203.0.113.9', peer: '76.76.21.1' });
  });

  it('never lets a forged value pick the peer address', () => {
    // A forger reaching Render directly can choose the client entry, but not the peer entry.
    const forged = resolveClientAddress(request('1.1.1.1, 198.51.100.7'), {
      behindProxy: true,
      hops: 2,
    });
    expect(forged.peer).toBe('198.51.100.7');
  });

  it('does not guess when the chain is shorter than configured, and drops invalid values', () => {
    expect(
      resolveClientAddress(request('198.51.100.7'), { behindProxy: true, hops: 2 }).client,
    ).toBe('198.51.100.7');
    expect(
      resolveClientAddress(request('not-an-ip, <script>'), { behindProxy: true, hops: 1 }).client,
    ).toBe('10.0.0.5');
    expect(resolveClientAddress(request(undefined), { behindProxy: true, hops: 1 }).client).toBe(
      '10.0.0.5',
    );
    expect(
      resolveClientAddress(request('::ffff:203.0.113.9'), { behindProxy: true, hops: 1 }).client,
    ).toBe('203.0.113.9');
  });
});

describe('login limiter', () => {
  it('blocks one client after five failures but not another', () => {
    const time = 0;
    const limiter = createLoginLimiter(() => time);
    for (let i = 0; i < 5; i++) limiter.recordFailure('1.1.1.1', 'edge');
    expect(limiter.check('1.1.1.1', 'edge').retryAfterSeconds).toBeGreaterThan(0);
    expect(limiter.check('2.2.2.2', 'edge').retryAfterSeconds).toBe(0);
  });

  it('never blocks everyone: global failures only add a bounded delay', () => {
    const limiter = createLoginLimiter();
    for (let i = 0; i < 40; i++) limiter.recordFailure(`10.0.0.${i}`, `peer-${i}`);
    const decision = limiter.check('203.0.113.1', 'peer-new');
    expect(decision.retryAfterSeconds).toBe(0);
    expect(decision.delayMs).toBeGreaterThan(0);
    expect(decision.delayMs).toBeLessThanOrEqual(2_000);
  });

  it('stops rotating forged client addresses through the peer counter', () => {
    const limiter = createLoginLimiter();
    for (let i = 0; i < 50; i++) limiter.recordFailure(`forged-${i}`, 'attacker-real-ip');
    expect(limiter.check('forged-new', 'attacker-real-ip').retryAfterSeconds).toBeGreaterThan(0);
  });

  it('forgets failures after the window and after a success', () => {
    let time = 0;
    const limiter = createLoginLimiter(() => time);
    for (let i = 0; i < 5; i++) limiter.recordFailure('a', 'p');
    time += 16 * 60_000;
    expect(limiter.check('a', 'p').retryAfterSeconds).toBe(0);
    for (let i = 0; i < 4; i++) limiter.recordFailure('a', 'p');
    limiter.recordSuccess('a');
    limiter.recordFailure('a', 'p');
    expect(limiter.check('a', 'p').retryAfterSeconds).toBe(0);
  });
});

describe('password hashing', () => {
  it('verifies the right password only', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(await verifyPassword('correct horse battery', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
    expect(await verifyPassword('x', 'not-a-hash')).toBe(false);
  });
});

describe('signed preview URLs', () => {
  it('stay valid longer than any cached response that contains them', () => {
    for (let offset = 0; offset < 24 * 3600; offset += 37) {
      const now = new Date(Date.UTC(2026, 11, 17, 0, 0, 0) + offset * 1000);
      expect(remainingValiditySeconds(now)).toBeGreaterThanOrEqual(3600);
      expect(remainingValiditySeconds(now)).toBeGreaterThan(PREVIEW_CACHE_SECONDS * 2);
    }
  });

  it('give the same signing time all hour, so the URL is stable', () => {
    const a = previewSigning(new Date('2026-12-17T10:01:00Z'));
    const b = previewSigning(new Date('2026-12-17T10:59:59Z'));
    expect(a.signingDate.getTime()).toBe(b.signingDate.getTime());
    expect(previewSigning(new Date('2026-12-17T11:00:00Z')).signingDate.getTime()).not.toBe(
      a.signingDate.getTime(),
    );
  });
});

describe('job timing', () => {
  it('treats a job as stuck only after every time limit has passed', () => {
    expect(STALE_AFTER_SECONDS * 1000).toBeGreaterThan(CONVERSION_TIMEOUT_MS + RENDER_TIMEOUT_MS);
  });
});

describe('storage environment marker', () => {
  it('writes a marker on first use and refuses a bucket from another environment', async () => {
    const storage = createFakeStorage();
    await assertBucketEnvironment(storage, 'development');
    await expect(assertBucketEnvironment(storage, 'development')).resolves.toBeUndefined();
    await expect(assertBucketEnvironment(storage, 'production')).rejects.toThrow(/separate bucket/);
  });
});
