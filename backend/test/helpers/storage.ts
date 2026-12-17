import { Readable } from 'node:stream';
import type { DownloadOptions, ObjectStorage } from '../../src/lib/object-storage.js';

export interface FakeStorage extends ObjectStorage {
  objects: Map<string, Buffer>;
  signed: { key: string; options: DownloadOptions }[];
  /** What the browser would do with the signed upload URL. */
  browserUpload(url: string, body: Buffer): void;
  failNextCopy(): void;
}

export function createFakeStorage(): FakeStorage {
  const objects = new Map<string, Buffer>();
  const signed: FakeStorage['signed'] = [];
  let failCopy = false;
  const get = (key: string): Buffer => {
    const found = objects.get(key);
    if (!found) throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' });
    return found;
  };
  return {
    objects,
    signed,
    failNextCopy() {
      failCopy = true;
    },
    browserUpload(url, body) {
      objects.set(new URL(url).searchParams.get('key') as string, body);
    },
    presignUpload(key, { size }) {
      return Promise.resolve({
        url: `https://storage.test/put?key=${encodeURIComponent(key)}&len=${size}`,
        headers: { 'content-type': 'application/octet-stream' },
      });
    },
    presignDownload(key, options) {
      signed.push({ key, options });
      return Promise.resolve(`https://storage.test/get/${key}?expires=${options.expiresInSeconds}`);
    },
    head: (key) => Promise.resolve(objects.has(key) ? { size: get(key).length } : null),
    read: (key) => Promise.resolve(Readable.from([get(key)])),
    readRange: (key, start, end) => Promise.resolve(get(key).subarray(start, end + 1)),
    put(key, body) {
      objects.set(key, body);
      return Promise.resolve();
    },
    copy(from, to) {
      if (failCopy) {
        failCopy = false;
        return Promise.reject(new Error('storage unavailable'));
      }
      objects.set(to, get(from));
      return Promise.resolve();
    },
    delete(key) {
      objects.delete(key);
      return Promise.resolve();
    },
  };
}
