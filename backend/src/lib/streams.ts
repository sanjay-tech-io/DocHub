import type { Readable } from 'node:stream';

export class TooLargeError extends Error {}

/** Collects a stream into memory, stopping as soon as it passes `maxBytes`. */
export async function readAll(stream: Readable, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.from(chunk as Uint8Array);
    total += buffer.length;
    if (total > maxBytes) {
      stream.destroy();
      throw new TooLargeError('The object is larger than expected.');
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}
