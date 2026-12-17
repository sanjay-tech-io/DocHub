import { AppError } from '../../lib/errors.js';

/** Opaque keyset cursor: a time and an id, so paging is stable and needs no OFFSET. */
export function encodeCursor(at: Date, id: string): string {
  return Buffer.from(`${at.toISOString()}|${id}`).toString('base64url');
}

export function decodeCursor(cursor: string | undefined): { at: Date; id: string } | null {
  if (!cursor) return null;
  const [iso, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const at = new Date(iso ?? '');
  if (Number.isNaN(at.getTime()) || !id || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw new AppError(400, 'BAD_CURSOR', 'The page cursor is not valid.');
  }
  return { at, id };
}

/** Postgres errors reach us wrapped by Prisma and the driver; match on the text they carry. */
export function pgMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const isOverlap = (error: unknown): boolean =>
  /23P01|session_slots_no_overlap/.test(pgMessage(error));
export const isLockedSlot = (error: unknown): boolean => /cannot be edited/.test(pgMessage(error));
export const isUniqueViolation = (error: unknown, name: string): boolean =>
  new RegExp(`23505|${name}|duplicate key`).test(pgMessage(error)) &&
  pgMessage(error).includes(name);
