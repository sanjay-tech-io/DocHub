import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';

/**
 * Public queries select only what a visitor may see. They never read an ORIGINAL row: the
 * original's name, type and size are copied onto the document at upload.
 */

export interface DocumentRow {
  id: string;
  title: string;
  description: string;
  kind: 'PDF' | 'OFFICE' | 'IMAGE' | 'OTHER';
  price_paise: number;
  currency: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  preview_status: 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED' | 'NOT_APPLICABLE';
  preview_error: string | null;
  preview_attempts: number;
  page_count: number | null;
  file_name: string;
  file_mime: string;
  file_size_bytes: bigint;
  created_at: Date;
  has_preview: boolean;
  has_seller_preview: boolean;
  has_sample: boolean;
}

export interface Cursor {
  createdAt: Date;
  id: string;
}

const columns = Prisma.sql`
  d.id, d.title, d.description, d.kind::text AS kind, d.price_paise, d.currency,
  d.status::text AS status, d.preview_status::text AS preview_status, d.preview_error,
  d.preview_attempts, d.page_count, d.file_name, d.file_mime, d.file_size_bytes, d.created_at,
  EXISTS (SELECT 1 FROM document_files f WHERE f.document_id = d.id
          AND f.role IN ('PREVIEW_AUTO', 'PREVIEW_SELLER')) AS has_preview,
  EXISTS (SELECT 1 FROM document_files f WHERE f.document_id = d.id
          AND f.role = 'PREVIEW_SELLER') AS has_seller_preview,
  EXISTS (SELECT 1 FROM document_files f WHERE f.document_id = d.id
          AND f.role = 'SAMPLE') AS has_sample`;

export function createDocumentsRepository(prisma: PrismaClient) {
  return {
    /** One query: published documents, newest first, with a keyset cursor (uses the index). */
    listPublished(limit: number, cursor: Cursor | null): Promise<DocumentRow[]> {
      const after = cursor
        ? Prisma.sql`AND (d.created_at, d.id) < (${cursor.createdAt}, ${cursor.id}::uuid)`
        : Prisma.empty;
      return prisma.$queryRaw<DocumentRow[]>`
        SELECT ${columns} FROM documents d
        WHERE d.status = 'PUBLISHED' ${after}
        ORDER BY d.created_at DESC, d.id DESC LIMIT ${limit}`;
    },

    async findPublished(id: string): Promise<DocumentRow | null> {
      const rows = await prisma.$queryRaw<DocumentRow[]>`
        SELECT ${columns} FROM documents d WHERE d.id = ${id}::uuid AND d.status = 'PUBLISHED'`;
      return rows[0] ?? null;
    },

    listAll(limit: number, cursor: Cursor | null): Promise<DocumentRow[]> {
      const after = cursor
        ? Prisma.sql`WHERE (d.created_at, d.id) < (${cursor.createdAt}, ${cursor.id}::uuid)`
        : Prisma.empty;
      return prisma.$queryRaw<DocumentRow[]>`
        SELECT ${columns} FROM documents d ${after}
        ORDER BY d.created_at DESC, d.id DESC LIMIT ${limit}`;
    },

    async findAny(id: string): Promise<DocumentRow | null> {
      const rows = await prisma.$queryRaw<DocumentRow[]>`
        SELECT ${columns} FROM documents d WHERE d.id = ${id}::uuid`;
      return rows[0] ?? null;
    },

    /** The seller's own preview wins over the automatic one. Never returns an ORIGINAL. */
    async previewKey(id: string, publishedOnly: boolean): Promise<string | null> {
      const rows = await prisma.$queryRaw<{ storage_key: string }[]>`
        SELECT f.storage_key FROM document_files f JOIN documents d ON d.id = f.document_id
        WHERE f.document_id = ${id}::uuid AND f.role IN ('PREVIEW_SELLER', 'PREVIEW_AUTO')
          AND (${!publishedOnly} OR d.status = 'PUBLISHED')
        ORDER BY (f.role = 'PREVIEW_SELLER') DESC LIMIT 1`;
      return rows[0]?.storage_key ?? null;
    },

    async sample(
      id: string,
      publishedOnly: boolean,
    ): Promise<{ storageKey: string; fileName: string } | null> {
      const rows = await prisma.$queryRaw<{ storage_key: string; file_name: string }[]>`
        SELECT f.storage_key, f.file_name FROM document_files f JOIN documents d ON d.id = f.document_id
        WHERE f.document_id = ${id}::uuid AND f.role = 'SAMPLE'
          AND (${!publishedOnly} OR d.status = 'PUBLISHED')`;
      const row = rows[0];
      return row ? { storageKey: row.storage_key, fileName: row.file_name } : null;
    },

    async updateDetails(
      id: string,
      data: {
        title?: string | undefined;
        description?: string | undefined;
        pricePaise?: number | undefined;
      },
    ): Promise<boolean> {
      const result = await prisma.document.updateMany({
        where: { id },
        data: {
          ...(data.title !== undefined ? { title: data.title } : {}),
          ...(data.description !== undefined ? { description: data.description } : {}),
          ...(data.pricePaise !== undefined ? { pricePaise: data.pricePaise } : {}),
        },
      });
      return result.count === 1;
    },

    /** Returns false when the document is not in a state that may be published. */
    async publish(id: string): Promise<boolean> {
      const result = await prisma.$executeRaw`
        UPDATE documents SET status = 'PUBLISHED', published_at = COALESCE(published_at, now()), updated_at = now()
        WHERE id = ${id}::uuid AND status IN ('DRAFT', 'ARCHIVED')`;
      return result === 1;
    },

    async archive(id: string): Promise<boolean> {
      const result = await prisma.$executeRaw`
        UPDATE documents SET status = 'ARCHIVED', updated_at = now()
        WHERE id = ${id}::uuid AND status <> 'ARCHIVED'`;
      return result === 1;
    },

    /** A failed preview goes back in the queue with a fresh attempt count. */
    async retryPreview(id: string): Promise<boolean> {
      const result = await prisma.$executeRaw`
        UPDATE documents SET preview_status = 'PENDING', preview_error = NULL, preview_attempts = 0, updated_at = now()
        WHERE id = ${id}::uuid AND preview_status = 'FAILED'`;
      return result === 1;
    },
  };
}

export type DocumentsRepository = ReturnType<typeof createDocumentsRepository>;
