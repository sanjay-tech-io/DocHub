import type {
  AdminDocument,
  AdminDocumentList,
  DocumentList,
  PublicDocument,
  PublicDocumentSummary,
} from '@docstore/shared';
import { AppError } from '../../lib/errors.js';
import type { ObjectStorage } from '../../lib/object-storage.js';
import type { Cursor, DocumentRow, DocumentsRepository } from './documents.repository.js';
import { previewSigning, SAMPLE_URL_SECONDS } from './preview-url.js';

export const DEFAULT_PAGE_SIZE = 24;
export const MAX_PAGE_SIZE = 60;

function encodeCursor(row: DocumentRow): string {
  return Buffer.from(JSON.stringify([row.created_at.toISOString(), row.id])).toString('base64url');
}

export function decodeCursor(value: string | undefined): Cursor | null {
  if (!value) return null;
  try {
    const [createdAt, id] = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as [
      string,
      string,
    ];
    const date = new Date(createdAt);
    if (Number.isNaN(date.getTime()) || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error('bad');
    return { createdAt: date, id };
  } catch {
    throw new AppError(400, 'INVALID_CURSOR', 'The page cursor is not valid.');
  }
}

const summary = (row: DocumentRow, base: string): PublicDocumentSummary => ({
  id: row.id,
  title: row.title,
  description: row.description,
  kind: row.kind,
  pricePaise: row.price_paise,
  currency: 'INR',
  pageCount: row.page_count,
  previewPath: row.has_preview ? `${base}/${row.id}/preview` : null,
});

const detail = (row: DocumentRow, base: string): PublicDocument => ({
  ...summary(row, base),
  fileName: row.file_name,
  mimeType: row.file_mime,
  sizeBytes: Number(row.file_size_bytes),
  samplePath: row.has_sample ? `${base}/${row.id}/sample` : null,
});

export function createDocumentsService(deps: {
  repository: DocumentsRepository;
  storage: ObjectStorage;
  now?: () => Date;
}) {
  const { repository, storage } = deps;
  const now = deps.now ?? (() => new Date());

  async function page(
    fetch: (limit: number, cursor: Cursor | null) => Promise<DocumentRow[]>,
    limit: number,
    cursor: string | undefined,
  ): Promise<{ rows: DocumentRow[]; nextCursor: string | null }> {
    const rows = await fetch(limit + 1, decodeCursor(cursor));
    const more = rows.length > limit;
    const items = more ? rows.slice(0, limit) : rows;
    const last = items.at(-1);
    return { rows: items, nextCursor: more && last ? encodeCursor(last) : null };
  }

  return {
    async list(limit: number, cursor: string | undefined): Promise<DocumentList> {
      const { rows, nextCursor } = await page(
        (l, c) => repository.listPublished(l, c),
        limit,
        cursor,
      );
      return { items: rows.map((row) => summary(row, '/documents')), nextCursor };
    },

    async get(id: string): Promise<PublicDocument> {
      const row = await repository.findPublished(id);
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
      return detail(row, '/documents');
    },

    /** The URL a visitor is sent to for the preview image. Cached; see preview-url.ts. */
    async previewUrl(id: string, publishedOnly: boolean): Promise<string> {
      const key = await repository.previewKey(id, publishedOnly);
      if (!key) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
      const { signingDate, expiresInSeconds } = previewSigning(now());
      return storage.presignDownload(key, { signingDate, expiresInSeconds });
    },

    /** Samples are public on purpose, but always sent as a download, never shown in the page. */
    async sampleUrl(id: string, publishedOnly: boolean): Promise<string> {
      const sample = await repository.sample(id, publishedOnly);
      if (!sample) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
      return storage.presignDownload(sample.storageKey, {
        expiresInSeconds: SAMPLE_URL_SECONDS,
        attachmentName: sample.fileName,
      });
    },

    async listAdmin(limit: number, cursor: string | undefined): Promise<AdminDocumentList> {
      const { rows, nextCursor } = await page((l, c) => repository.listAll(l, c), limit, cursor);
      return { items: rows.map(toAdmin), nextCursor };
    },

    async getAdmin(id: string): Promise<AdminDocument> {
      const row = await repository.findAny(id);
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
      return toAdmin(row);
    },

    async updateDetails(
      id: string,
      data: {
        title?: string | undefined;
        description?: string | undefined;
        pricePaise?: number | undefined;
      },
    ): Promise<AdminDocument> {
      if (!(await repository.updateDetails(id, data)))
        throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
      return this.getAdmin(id);
    },

    async publish(id: string): Promise<AdminDocument> {
      const row = await repository.findAny(id);
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
      if (row.preview_status !== 'READY' && row.preview_status !== 'NOT_APPLICABLE') {
        throw new AppError(
          409,
          'PREVIEW_NOT_READY',
          'The preview is not ready, so the document cannot be published yet.',
        );
      }
      await repository.publish(id);
      return this.getAdmin(id);
    },

    async archive(id: string): Promise<AdminDocument> {
      const row = await repository.findAny(id);
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
      await repository.archive(id);
      return this.getAdmin(id);
    },

    async retryPreview(id: string): Promise<AdminDocument> {
      if (!(await repository.retryPreview(id))) {
        throw new AppError(409, 'NOT_RETRYABLE', 'Only a failed preview can be retried.');
      }
      return this.getAdmin(id);
    },
  };
}

export const toAdmin = (row: DocumentRow): AdminDocument => ({
  ...detail(row, '/admin/documents'),
  status: row.status,
  previewStatus: row.preview_status,
  previewError: row.preview_error,
  previewAttempts: row.preview_attempts,
  hasSellerPreview: row.has_seller_preview,
  createdAt: row.created_at.toISOString(),
});

export type DocumentsService = ReturnType<typeof createDocumentsService>;
