import { createHash, randomUUID } from 'node:crypto';
import {
  MAX_SAMPLE_BYTES,
  MAX_SELLER_PREVIEW_BYTES,
  type AdminDocument,
  type CompleteUpload,
  type RequestUpload,
  type SignedUploadResponse,
} from '@docstore/shared';
import type { FastifyBaseLogger } from 'fastify';
import sharp from 'sharp';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import type { FileRole } from '../../generated/prisma/enums.js';
import { AppError } from '../../lib/errors.js';
import type { ObjectStorage } from '../../lib/object-storage.js';
import { readAll, TooLargeError } from '../../lib/streams.js';
import type { DocumentsRepository } from '../documents/documents.repository.js';
import { toAdmin } from '../documents/documents.service.js';
import { detectFile, type DetectedFile } from '../files/detect.js';

const UPLOAD_URL_SECONDS = 15 * 60;
const COMPLETE_GRACE_MS = 10 * 60_000;
const SWEEP_GRACE_MS = 15 * 60_000;
const OBJECT_JOURNAL_MS = 30 * 60_000;
const MAX_OPEN_UPLOADS = 20;
const SELLER_PREVIEW_PIXELS = 40_000_000;
const HEAD_BYTES = 65_536;

/** A reason the seller can read. Becomes a 422 and abandons the upload. */
class Rejected extends Error {}

const sha256Hex = (buffer: Buffer): string => createHash('sha256').update(buffer).digest('hex');

export function cleanFileName(raw: string): string {
  const base =
    Array.from(raw, (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? '' : ch))
      .join('')
      .split(/[\\/]/)
      .pop() ?? '';
  const trimmed = base.trim().slice(0, 200);
  return trimmed === '' || trimmed === '.' || trimmed === '..' ? 'file' : trimmed;
}

export interface UploadsDeps {
  prisma: PrismaClient;
  storage: ObjectStorage;
  documents: DocumentsRepository;
  logger: FastifyBaseLogger;
  maxOriginalBytes: number;
  /** Called after a document is queued for a preview. */
  onPreviewQueued?: () => void;
  now?: () => number;
}

export function createUploadsService(deps: UploadsDeps) {
  const { prisma, storage, logger } = deps;
  const now = deps.now ?? Date.now;

  async function requestUpload(input: RequestUpload): Promise<SignedUploadResponse> {
    const limit =
      input.purpose === 'ORIGINAL'
        ? deps.maxOriginalBytes
        : input.purpose === 'PREVIEW_SELLER'
          ? MAX_SELLER_PREVIEW_BYTES
          : MAX_SAMPLE_BYTES;
    if (input.size > limit) {
      throw new AppError(
        413,
        'FILE_TOO_LARGE',
        `That file is larger than the ${Math.floor(limit / 1024 / 1024)} MB limit.`,
      );
    }
    if (input.purpose !== 'ORIGINAL') {
      if (!input.documentId)
        throw new AppError(400, 'DOCUMENT_REQUIRED', 'A document is required.');
      if (!(await deps.documents.findAny(input.documentId))) {
        throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
      }
    }
    const open = await prisma.upload.count({
      where: {
        status: 'ISSUED',
        expiresAt: { gt: new Date(now()) },
        storageKey: { startsWith: 'tmp/' },
      },
    });
    if (open >= MAX_OPEN_UPLOADS) {
      throw new AppError(
        429,
        'TOO_MANY_UPLOADS',
        'Too many uploads are waiting. Finish or wait for them to expire.',
      );
    }

    const id = randomUUID();
    const key = `tmp/${id}`;
    const expiresAt = new Date(now() + UPLOAD_URL_SECONDS * 1000);
    // Recorded first: if the browser uploads and never completes, the sweeper finds it here.
    await prisma.upload.create({
      data: {
        id,
        storageKey: key,
        purpose: input.purpose,
        fileName: cleanFileName(input.fileName),
        declaredSize: BigInt(input.size),
        documentId: input.documentId ?? null,
        expiresAt,
      },
    });
    const signed = await storage.presignUpload(key, {
      size: input.size,
      expiresInSeconds: UPLOAD_URL_SECONDS,
    });
    return {
      uploadId: id,
      url: signed.url,
      headers: signed.headers,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /** Streams the stored object once: counts bytes, hashes it, keeps the first bytes. */
  async function inspectObject(key: string, declared: number) {
    const stream = await storage.read(key);
    const hash = createHash('sha256');
    const head: Buffer[] = [];
    let headLength = 0;
    let total = 0;
    for await (const chunk of stream) {
      const buffer = Buffer.from(chunk as Uint8Array);
      total += buffer.length;
      if (total > declared) {
        stream.destroy();
        throw new Rejected('The uploaded file is larger than it was declared to be.');
      }
      hash.update(buffer);
      if (headLength < HEAD_BYTES) {
        head.push(buffer.subarray(0, HEAD_BYTES - headLength));
        headLength += Math.min(buffer.length, HEAD_BYTES - headLength);
      }
    }
    if (total !== declared)
      throw new Rejected('The uploaded file is smaller than it was declared to be.');
    return { sha256: hash.digest('hex'), head: Buffer.concat(head) };
  }

  async function loadAdmin(documentId: string): Promise<AdminDocument> {
    const row = await deps.documents.findAny(documentId);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
    return toAdmin(row);
  }

  async function journal(key: string, purpose: FileRole, documentId: string | null): Promise<void> {
    await prisma.upload.create({
      data: {
        storageKey: key,
        purpose,
        documentId,
        expiresAt: new Date(now() + OBJECT_JOURNAL_MS),
      },
    });
  }

  async function removeQuietly(...keys: string[]): Promise<void> {
    for (const key of keys) {
      try {
        await storage.delete(key);
        await prisma.upload.updateMany({
          where: { storageKey: key },
          data: { status: 'ABANDONED' },
        });
      } catch (error) {
        // The record stays open, so the sweeper deletes it later.
        logger.warn({ err: error }, 'could not delete a stored object now');
      }
    }
  }

  async function completeUpload(uploadId: string, details: CompleteUpload): Promise<AdminDocument> {
    const upload = await prisma.upload.findUnique({ where: { id: uploadId } });
    if (!upload || !upload.storageKey.startsWith('tmp/')) {
      throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
    }
    if (upload.purpose === 'ORIGINAL' && details.pricePaise === undefined) {
      throw new AppError(400, 'PRICE_REQUIRED', 'A price is required.');
    }
    // Only one request may complete an upload.
    const claimed = await prisma.upload.updateMany({
      where: {
        id: uploadId,
        status: 'ISSUED',
        expiresAt: { gt: new Date(now() - COMPLETE_GRACE_MS) },
      },
      data: { status: 'COMPLETING' },
    });
    if (claimed.count !== 1) {
      throw new AppError(
        409,
        'UPLOAD_NOT_OPEN',
        'This upload is finished or has expired. Start again.',
      );
    }

    const tmpKey = upload.storageKey;
    const declared = Number(upload.declaredSize ?? 0);
    const fileName = upload.fileName ?? 'file';
    const created: string[] = [];
    try {
      const stored = await storage.head(tmpKey);
      if (!stored) {
        await prisma.upload.update({ where: { id: uploadId }, data: { status: 'ISSUED' } });
        throw new AppError(409, 'UPLOAD_MISSING', 'The file has not arrived in storage yet.');
      }
      if (stored.size !== declared)
        throw new Rejected('The uploaded file is not the size that was declared.');

      const { sha256, head } = await inspectObject(tmpKey, declared);
      const verdict = await detectFile({
        fileName,
        head,
        reader: {
          size: declared,
          read: (offset, length) => storage.readRange(tmpKey, offset, offset + length - 1),
        },
      });
      if (!verdict.ok) throw new Rejected(verdict.reason);

      let document: AdminDocument;
      if (upload.purpose === 'ORIGINAL') {
        document = await storeOriginal({
          upload,
          tmpKey,
          fileName,
          declared,
          sha256,
          verdict,
          details,
          created,
        });
      } else if (upload.purpose === 'PREVIEW_SELLER') {
        document = await storeSellerPreview({ upload, tmpKey, verdict, created });
      } else {
        document = await storeSample({
          upload,
          tmpKey,
          fileName,
          declared,
          sha256,
          verdict,
          created,
        });
      }

      await prisma.upload.update({ where: { id: uploadId }, data: { status: 'DONE' } });
      await removeQuietly(tmpKey);
      return document;
    } catch (error) {
      if (error instanceof AppError) throw error;
      // Nothing half-made stays behind: the temporary object and anything copied are removed.
      await removeQuietly(tmpKey, ...created);
      if (error instanceof Rejected || error instanceof TooLargeError) {
        await prisma.upload.update({
          where: { id: uploadId },
          data: { status: 'ABANDONED', failureReason: error.message.slice(0, 300) },
        });
        throw new AppError(422, 'FILE_REJECTED', error.message);
      }
      await prisma.upload.update({
        where: { id: uploadId },
        data: { status: 'ABANDONED', failureReason: 'internal error' },
      });
      throw error;
    }
  }

  interface Common {
    upload: { id: string; documentId: string | null };
    tmpKey: string;
    verdict: DetectedFile;
    created: string[];
  }

  async function storeOriginal(
    input: Common & { fileName: string; declared: number; sha256: string; details: CompleteUpload },
  ): Promise<AdminDocument> {
    const { tmpKey, fileName, declared, sha256, verdict, details, created } = input;
    const documentId = randomUUID();
    const key = `originals/${documentId}/${randomUUID()}`;
    await journal(key, 'ORIGINAL', documentId);
    created.push(key);
    await storage.copy(tmpKey, key);

    const title =
      details.title ??
      (fileName
        .replace(/\.[^.]*$/, '')
        .slice(0, 200)
        .trim() ||
        'Untitled');
    await prisma.$transaction(async (tx) => {
      await tx.document.create({
        data: {
          id: documentId,
          title,
          description: details.description ?? '',
          kind: verdict.kind,
          pricePaise: details.pricePaise as number,
          previewStatus: verdict.kind === 'OTHER' ? 'NOT_APPLICABLE' : 'PENDING',
          fileName,
          fileMime: verdict.mime,
          fileSizeBytes: BigInt(declared),
          files: {
            create: {
              role: 'ORIGINAL',
              storageKey: key,
              fileName,
              mimeType: verdict.mime,
              sizeBytes: BigInt(declared),
              sha256,
            },
          },
        },
      });
      await tx.upload.update({ where: { storageKey: key }, data: { status: 'DONE' } });
    });
    created.length = 0;
    if (verdict.kind !== 'OTHER') deps.onPreviewQueued?.();
    return loadAdmin(documentId);
  }

  /** Replaces the file in a role. Returns the old object's key so it can be deleted. */
  async function replaceFile(
    documentId: string,
    role: 'PREVIEW_SELLER' | 'SAMPLE',
    file: { key: string; fileName: string; mime: string; size: number; sha256: string },
    afterReplace?: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<string | null> {
    return prisma.$transaction(async (tx) => {
      const old = await tx.documentFile.findUnique({
        where: { documentId_role: { documentId, role } },
      });
      if (old) await tx.documentFile.delete({ where: { id: old.id } });
      await tx.documentFile.create({
        data: {
          documentId,
          role,
          storageKey: file.key,
          fileName: file.fileName,
          mimeType: file.mime,
          sizeBytes: BigInt(file.size),
          sha256: file.sha256,
        },
      });
      await tx.upload.update({ where: { storageKey: file.key }, data: { status: 'DONE' } });
      await afterReplace?.(tx);
      return old?.storageKey ?? null;
    });
  }

  async function retireOld(key: string | null, role: FileRole, documentId: string): Promise<void> {
    if (!key) return;
    await prisma.upload.upsert({
      where: { storageKey: key },
      create: {
        storageKey: key,
        purpose: role,
        documentId,
        status: 'ISSUED',
        expiresAt: new Date(now()),
      },
      update: { status: 'ISSUED', expiresAt: new Date(now()) },
    });
    await removeQuietly(key);
  }

  async function storeSellerPreview(input: Common): Promise<AdminDocument> {
    const { upload, tmpKey, verdict, created } = input;
    const documentId = upload.documentId as string;
    if (!['png', 'jpeg', 'webp'].includes(verdict.family)) {
      throw new Rejected('A preview must be a PNG, JPEG or WebP image.');
    }
    const bytes = await readAll(await storage.read(tmpKey), MAX_SELLER_PREVIEW_BYTES);
    let webp: Buffer;
    try {
      // Re-encoding removes metadata and anything hidden in the file; only pixels survive.
      webp = await sharp(bytes, { limitInputPixels: SELLER_PREVIEW_PIXELS, failOn: 'error' })
        .rotate()
        .resize({ width: 1600, height: 2400, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 75 })
        .toBuffer();
    } catch (error) {
      throw new Rejected(
        /pixel limit/i.test((error as Error).message)
          ? 'The preview image is too large (over 40 megapixels).'
          : 'The preview image is damaged.',
      );
    }
    const key = `previews/${documentId}/${randomUUID()}.webp`;
    await journal(key, 'PREVIEW_SELLER', documentId);
    created.push(key);
    await storage.put(key, webp, 'image/webp');
    const old = await replaceFile(
      documentId,
      'PREVIEW_SELLER',
      {
        key,
        fileName: 'preview.webp',
        mime: 'image/webp',
        size: webp.length,
        sha256: sha256Hex(webp),
      },
      async (tx) => {
        // The seller's preview is enough to publish: a waiting or failed automatic preview is no longer needed.
        await tx.$executeRaw`
          UPDATE documents SET preview_status = 'READY', preview_error = NULL, preview_started_at = NULL, updated_at = now()
          WHERE id = ${documentId}::uuid AND preview_status IN ('PENDING', 'FAILED')`;
      },
    );
    created.length = 0;
    await retireOld(old, 'PREVIEW_SELLER', documentId);
    return loadAdmin(documentId);
  }

  async function storeSample(
    input: Common & { fileName: string; declared: number; sha256: string },
  ): Promise<AdminDocument> {
    const { upload, tmpKey, fileName, declared, sha256, verdict, created } = input;
    const documentId = upload.documentId as string;
    const original = await prisma.documentFile.findUnique({
      where: { documentId_role: { documentId, role: 'ORIGINAL' } },
      select: { sha256: true },
    });
    if (original?.sha256 === sha256) {
      throw new Rejected(
        'The sample is identical to the original file. A sample must be a smaller extract.',
      );
    }
    const key = `samples/${documentId}/${randomUUID()}`;
    await journal(key, 'SAMPLE', documentId);
    created.push(key);
    await storage.copy(tmpKey, key);
    const old = await replaceFile(documentId, 'SAMPLE', {
      key,
      fileName,
      mime: verdict.mime,
      size: declared,
      sha256,
    });
    created.length = 0;
    await retireOld(old, 'SAMPLE', documentId);
    return loadAdmin(documentId);
  }

  /**
   * Deletes objects this server recorded and never linked to a document. It never lists the
   * bucket, so it cannot touch anything another environment or another tool put there.
   */
  async function sweep(): Promise<{ deleted: number }> {
    const rows = await prisma.upload.findMany({
      where: {
        status: { in: ['ISSUED', 'COMPLETING'] },
        expiresAt: { lt: new Date(now() - SWEEP_GRACE_MS) },
      },
      orderBy: { expiresAt: 'asc' },
      take: 100,
    });
    let deleted = 0;
    for (const row of rows) {
      const linked = await prisma.documentFile.findUnique({
        where: { storageKey: row.storageKey },
      });
      if (linked) {
        await prisma.upload.update({ where: { id: row.id }, data: { status: 'DONE' } });
        continue;
      }
      try {
        await storage.delete(row.storageKey);
        await prisma.upload.update({
          where: { id: row.id },
          data: { status: 'ABANDONED', failureReason: row.failureReason ?? 'never completed' },
        });
        deleted++;
      } catch (error) {
        logger.warn({ err: error }, 'sweeper could not delete an object; will retry');
      }
    }
    const old = new Date(now() - 7 * 24 * 3_600_000);
    await prisma.upload.deleteMany({
      where: { status: { in: ['DONE', 'ABANDONED'] }, createdAt: { lt: old } },
    });
    await prisma.adminSession.deleteMany({ where: { expiresAt: { lt: new Date(now()) } } });
    return { deleted };
  }

  return { requestUpload, completeUpload, sweep };
}

export type UploadsService = ReturnType<typeof createUploadsService>;
