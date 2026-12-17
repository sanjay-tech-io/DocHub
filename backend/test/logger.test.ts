import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../src/lib/logger.js';
import { scrub } from '../src/lib/scrub.js';

describe('logging', () => {
  it('redacts secrets and emails in structured fields', () => {
    let output = '';
    const destination = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        output += chunk.toString();
        callback();
      },
    });
    const logger = createLogger({ LOG_LEVEL: 'info', NODE_ENV: 'test' }, destination);
    logger.info({ email: 'buyer@example.com', order: { token: 'tok-123' } }, 'test');
    expect(output).not.toContain('buyer@example.com');
    expect(output).not.toContain('tok-123');
    expect(output).toContain('[redacted]');
  });

  it('scrubs credentials and emails from text', () => {
    expect(scrub('postgresql://app:pa55@host/db failed for john.doe@mail.co.in')).toBe(
      'postgresql://[redacted]@host/db failed for j***@mail.co.in',
    );
  });
});
