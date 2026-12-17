import { describe, expect, it } from 'vitest';
import { errorResponseSchema, healthResponseSchema } from '../src/index.js';

describe('shared schemas', () => {
  it('accepts a healthy response and rejects anything else', () => {
    expect(healthResponseSchema.safeParse({ status: 'ok' }).success).toBe(true);
    expect(healthResponseSchema.safeParse({ status: 'down' }).success).toBe(false);
  });

  it('requires a request id on errors', () => {
    const result = errorResponseSchema.safeParse({ error: { code: 'X', message: 'y' } });
    expect(result.success).toBe(false);
  });
});
