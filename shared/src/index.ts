import { z } from 'zod';

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const readyResponseSchema = z.object({
  status: z.enum(['ready', 'unavailable']),
  checks: z.object({ database: z.enum(['ok', 'failed']) }),
});
export type ReadyResponse = z.infer<typeof readyResponseSchema>;

/** The one error shape every API endpoint returns. */
export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;

// --- Documents -------------------------------------------------------------------------

export const documentKindSchema = z.enum(['PDF', 'OFFICE', 'IMAGE', 'OTHER']);
export type DocumentKind = z.infer<typeof documentKindSchema>;
export const previewStatusSchema = z.enum([
  'PENDING',
  'PROCESSING',
  'READY',
  'FAILED',
  'NOT_APPLICABLE',
]);
export type PreviewStatus = z.infer<typeof previewStatusSchema>;
export const documentStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']);

/** Smallest price the database accepts, in paise (INR 1). */
export const MIN_PRICE_PAISE = 100;
export const MAX_PRICE_PAISE = 10_000_000;
export const MAX_ORIGINAL_BYTES = 50 * 1024 * 1024;
export const MAX_SELLER_PREVIEW_BYTES = 5 * 1024 * 1024;
export const MAX_SAMPLE_BYTES = 25 * 1024 * 1024;

export const publicDocumentSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  description: z.string(),
  kind: documentKindSchema,
  pricePaise: z.number().int(),
  currency: z.literal('INR'),
  pageCount: z.number().int().nullable(),
  /** Path that redirects to the preview image, or null when there is none. */
  previewPath: z.string().nullable(),
});
export type PublicDocumentSummary = z.infer<typeof publicDocumentSummarySchema>;

export const publicDocumentSchema = publicDocumentSummarySchema.extend({
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int(),
  samplePath: z.string().nullable(),
});
export type PublicDocument = z.infer<typeof publicDocumentSchema>;

export const documentListSchema = z.object({
  items: z.array(publicDocumentSummarySchema),
  nextCursor: z.string().nullable(),
});
export type DocumentList = z.infer<typeof documentListSchema>;

export const adminDocumentSchema = publicDocumentSchema.extend({
  status: documentStatusSchema,
  previewStatus: previewStatusSchema,
  previewError: z.string().nullable(),
  previewAttempts: z.number().int(),
  hasSellerPreview: z.boolean(),
  createdAt: z.string(),
});
export type AdminDocument = z.infer<typeof adminDocumentSchema>;
export const adminDocumentListSchema = z.object({
  items: z.array(adminDocumentSchema),
  nextCursor: z.string().nullable(),
});
export type AdminDocumentList = z.infer<typeof adminDocumentListSchema>;

// --- Admin -----------------------------------------------------------------------------

export const loginRequestSchema = z.object({ password: z.string().min(1).max(200) });
export const sessionResponseSchema = z.object({ csrfToken: z.string() });
export type SessionResponse = z.infer<typeof sessionResponseSchema>;

export const uploadPurposeSchema = z.enum(['ORIGINAL', 'PREVIEW_SELLER', 'SAMPLE']);
export type UploadPurpose = z.infer<typeof uploadPurposeSchema>;

export const requestUploadSchema = z.object({
  purpose: uploadPurposeSchema,
  fileName: z.string().min(1).max(255),
  size: z.number().int().min(1).max(MAX_ORIGINAL_BYTES),
  /** Required for PREVIEW_SELLER and SAMPLE. */
  documentId: z.uuid().optional(),
});
export type RequestUpload = z.infer<typeof requestUploadSchema>;

export const signedUploadSchema = z.object({
  uploadId: z.uuid(),
  url: z.url(),
  headers: z.record(z.string(), z.string()),
  expiresAt: z.string(),
});
export type SignedUploadResponse = z.infer<typeof signedUploadSchema>;

export const documentDetailsSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000).default(''),
  pricePaise: z.number().int().min(MIN_PRICE_PAISE).max(MAX_PRICE_PAISE),
});
export type DocumentDetails = z.infer<typeof documentDetailsSchema>;

/** Sent when an upload has finished. Details are needed only for a new document. */
export const completeUploadSchema = documentDetailsSchema.partial().default({});
export type CompleteUpload = z.infer<typeof completeUploadSchema>;

export const completeUploadResponseSchema = z.object({ document: adminDocumentSchema });
export type CompleteUploadResponse = z.infer<typeof completeUploadResponseSchema>;
