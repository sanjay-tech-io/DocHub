import { describe, expect, it } from 'vitest';
import { formatSize, rupeesToPaise } from '../src/format.js';

describe('rupeesToPaise', () => {
  it.each([
    ['49', 4900],
    ['49.5', 4950],
    ['49.50', 4950],
    ['0.10', 10],
    ['1999.99', 199999],
    [' 5 ', 500],
  ])('%s -> %i', (text, paise) => {
    expect(rupeesToPaise(text)).toBe(paise);
  });

  it.each(['', 'abc', '1.999', '-5', '1,000', '12345678', '1e3', '.5'])('rejects %j', (text) => {
    expect(rupeesToPaise(text)).toBeNull();
  });
});

describe('formatSize', () => {
  it('uses the right unit', () => {
    expect(formatSize(500)).toBe('500 B');
    expect(formatSize(2048)).toBe('2.0 KB');
    expect(formatSize(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
