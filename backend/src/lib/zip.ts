import { inflateRaw } from 'node:zlib';
import { promisify } from 'node:util';

const inflate = promisify(inflateRaw);

/** Reads `length` bytes from `offset`. Works on a buffer or on ranged storage reads. */
export interface RangeReader {
  size: number;
  read(offset: number, length: number): Promise<Buffer>;
}

export function bufferReader(buffer: Buffer): RangeReader {
  return {
    size: buffer.length,
    read: (offset, length) => Promise.resolve(buffer.subarray(offset, offset + length)),
  };
}

export interface ZipEntry {
  name: string;
  method: number;
  encrypted: boolean;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

export class ZipError extends Error {}

const MAX_ENTRIES = 10_000;
const MAX_DIRECTORY_BYTES = 8 * 1024 * 1024;

function u64(buffer: Buffer, offset: number): number {
  const value = buffer.readBigUInt64LE(offset);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new ZipError('The zip file is not valid.');
  return Number(value);
}

/** Reads the zip directory without opening any entry. Handles zip64. */
export async function readZipDirectory(reader: RangeReader): Promise<ZipEntry[]> {
  if (reader.size < 22) throw new ZipError('The zip file is too small to be valid.');
  const tailLength = Math.min(reader.size, 65_557);
  const tailStart = reader.size - tailLength;
  const tail = await reader.read(tailStart, tailLength);

  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError('The zip directory could not be found.');

  let count = tail.readUInt16LE(eocd + 10);
  let directorySize = tail.readUInt32LE(eocd + 12);
  let directoryOffset = tail.readUInt32LE(eocd + 16);

  if (count === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) {
    const locator = eocd - 20;
    if (locator < 0 || tail.readUInt32LE(locator) !== 0x07064b50) {
      throw new ZipError('The zip64 directory could not be found.');
    }
    const zip64Offset = u64(tail, locator + 8);
    const zip64 = await reader.read(zip64Offset, 56);
    if (zip64.length < 56 || zip64.readUInt32LE(0) !== 0x06064b50) {
      throw new ZipError('The zip64 directory is not valid.');
    }
    count = u64(zip64, 32);
    directorySize = u64(zip64, 40);
    directoryOffset = u64(zip64, 48);
  }

  if (count > MAX_ENTRIES) throw new ZipError(`The zip file has too many entries (${count}).`);
  if (directorySize > MAX_DIRECTORY_BYTES || directoryOffset + directorySize > reader.size) {
    throw new ZipError('The zip directory is not valid.');
  }

  const directory = await reader.read(directoryOffset, directorySize);
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > directory.length || directory.readUInt32LE(at) !== 0x02014b50) {
      throw new ZipError('The zip directory is damaged.');
    }
    const flags = directory.readUInt16LE(at + 8);
    const nameLength = directory.readUInt16LE(at + 28);
    const extraLength = directory.readUInt16LE(at + 30);
    const commentLength = directory.readUInt16LE(at + 32);
    let compressedSize = directory.readUInt32LE(at + 20);
    let uncompressedSize = directory.readUInt32LE(at + 24);
    let localHeaderOffset = directory.readUInt32LE(at + 42);
    const end = at + 46 + nameLength + extraLength + commentLength;
    if (end > directory.length) throw new ZipError('The zip directory is damaged.');
    const name = directory.toString('utf8', at + 46, at + 46 + nameLength);

    // zip64 extended information replaces the fields that are 0xFFFFFFFF, in a fixed order.
    const extra = directory.subarray(at + 46 + nameLength, at + 46 + nameLength + extraLength);
    for (let e = 0; e + 4 <= extra.length;) {
      const id = extra.readUInt16LE(e);
      const size = extra.readUInt16LE(e + 2);
      if (id === 0x0001) {
        let p = e + 4;
        if (uncompressedSize === 0xffffffff) {
          uncompressedSize = u64(extra, p);
          p += 8;
        }
        if (compressedSize === 0xffffffff) {
          compressedSize = u64(extra, p);
          p += 8;
        }
        if (localHeaderOffset === 0xffffffff) localHeaderOffset = u64(extra, p);
      }
      e += 4 + size;
    }

    entries.push({
      name,
      method: directory.readUInt16LE(at + 10),
      encrypted: (flags & 1) !== 0,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    at = end;
  }
  return entries;
}

export interface ZipLimits {
  maxEntries: number;
  maxTotalBytes: number;
  maxRatio: number;
}

/** Cheap checks on the directory alone. Returns a reason in plain words, or null if it passes. */
export function checkZipDirectory(
  entries: ZipEntry[],
  archiveSize: number,
  limits: ZipLimits,
): string | null {
  if (entries.length > limits.maxEntries) return 'The file contains too many parts.';
  const seen = new Set<string>();
  let total = 0;
  for (const entry of entries) {
    const segments = entry.name.split('/');
    if (
      entry.name.startsWith('/') ||
      entry.name.includes('\\') ||
      entry.name.includes('\0') ||
      segments.includes('..')
    ) {
      return 'The file contains a part with an unsafe path.';
    }
    if (seen.has(entry.name)) return 'The file contains duplicate parts.';
    seen.add(entry.name);
    if (entry.encrypted) return 'The file contains encrypted parts.';
    if (entry.method !== 0 && entry.method !== 8)
      return 'The file uses an unsupported compression.';
    total += entry.uncompressedSize;
    if (
      entry.uncompressedSize > 10_000_000 &&
      entry.uncompressedSize > entry.compressedSize * 100
    ) {
      return 'The file expands far more than a real document does (possible zip bomb).';
    }
  }
  if (total > limits.maxTotalBytes) return 'The file is too large once unpacked.';
  if (total > 50_000_000 && total > archiveSize * limits.maxRatio) {
    return 'The file expands far more than a real document does (possible zip bomb).';
  }
  return null;
}

/**
 * Reads one entry, refusing to produce more than `maxBytes`. The directory's declared sizes
 * can lie, so the limit is enforced while inflating. Needs the whole archive in memory.
 */
export async function readZipEntry(
  archive: Buffer,
  entry: ZipEntry,
  maxBytes: number,
): Promise<Buffer> {
  const at = entry.localHeaderOffset;
  if (at + 30 > archive.length || archive.readUInt32LE(at) !== 0x04034b50) {
    throw new ZipError('The zip file is damaged.');
  }
  const start = at + 30 + archive.readUInt16LE(at + 26) + archive.readUInt16LE(at + 28);
  const data = archive.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) {
    if (data.length > maxBytes) throw new ZipError('A part of the file is too large.');
    return data;
  }
  try {
    return await inflate(data, { maxOutputLength: maxBytes });
  } catch {
    throw new ZipError('A part of the file is damaged or expands too much.');
  }
}
