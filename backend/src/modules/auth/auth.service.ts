import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { AppError } from '../../lib/errors.js';
import { createLoginLimiter, type LoginLimiter } from './login-limiter.js';
import { verifyPassword } from './password.js';

export const SESSION_LIFETIME_MS = 12 * 60 * 60_000;
const TOUCH_EVERY_MS = 60_000;

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface AuthDeps {
  prisma: PrismaClient;
  passwordHash: string;
  sessionSecret: string;
  limiter?: LoginLimiter;
  now?: () => number;
}

export interface AdminSessionInfo {
  csrfToken: string;
}

export function createAuthService(deps: AuthDeps) {
  const { prisma } = deps;
  const limiter = deps.limiter ?? createLoginLimiter(deps.now);
  const now = deps.now ?? Date.now;

  /** Derived from the session token, so it needs no storage and cannot be guessed. */
  function csrfFor(token: string): string {
    return createHmac('sha256', deps.sessionSecret).update(`csrf:${token}`).digest('base64url');
  }

  return {
    csrfFor,

    csrfMatches(token: string, supplied: string | undefined): boolean {
      if (!supplied) return false;
      const a = Buffer.from(csrfFor(token));
      const b = Buffer.from(supplied);
      return a.length === b.length && timingSafeEqual(a, b);
    },

    async login(
      password: string,
      address: { client: string; peer: string },
    ): Promise<{ token: string; expiresAt: Date }> {
      const decision = limiter.check(address.client, address.peer);
      if (decision.retryAfterSeconds > 0) {
        throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed attempts. Try again later.');
      }
      if (decision.delayMs > 0) await sleep(decision.delayMs);

      // Always do the full hashing work, so timing does not reveal anything.
      const valid = await verifyPassword(password, deps.passwordHash);
      if (!valid) {
        limiter.recordFailure(address.client, address.peer);
        throw new AppError(401, 'INVALID_CREDENTIALS', 'The password is not correct.');
      }
      limiter.recordSuccess(address.client);

      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(now() + SESSION_LIFETIME_MS);
      await prisma.adminSession.create({ data: { tokenHash: sha256(token), expiresAt } });
      return { token, expiresAt };
    },

    /** Seconds the caller must wait, or 0. Lets the route set Retry-After. */
    retryAfter(address: { client: string; peer: string }): number {
      return limiter.check(address.client, address.peer).retryAfterSeconds;
    },

    async authenticate(token: string | undefined): Promise<AdminSessionInfo | null> {
      if (!token || token.length > 100) return null;
      const session = await prisma.adminSession.findUnique({ where: { tokenHash: sha256(token) } });
      if (!session || session.expiresAt.getTime() <= now()) return null;
      if (now() - session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
        await prisma.adminSession.update({
          where: { id: session.id },
          data: { lastSeenAt: new Date(now()) },
        });
      }
      return { csrfToken: csrfFor(token) };
    },

    async logout(token: string): Promise<void> {
      await prisma.adminSession.deleteMany({ where: { tokenHash: sha256(token) } });
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
