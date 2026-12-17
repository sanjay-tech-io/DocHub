import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * The access token of an order is HMAC(secret, order id). The same order always gets the same
 * token, so a replayed order request can hand it out again. Only its SHA-256 hash is stored,
 * and the secret stays in the environment, so a database leak alone reveals no token.
 */
export function deriveOrderToken(secret: string, orderId: string): string {
  return createHmac('sha256', secret).update(`order-access:${orderId}`).digest('base64url');
}

export function hashOrderToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Constant-time check of a presented token against the stored hash. */
export function orderTokenMatches(presented: unknown, storedHash: string | null): boolean {
  if (typeof presented !== 'string' || presented.length < 20 || presented.length > 100)
    return false;
  if (!storedHash) return false;
  const a = Buffer.from(hashOrderToken(presented), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
