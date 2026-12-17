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

// --- Video sessions --------------------------------------------------------------------

export const MIN_SESSION_MINUTES = 15;
export const MAX_SESSION_MINUTES = 180;

const isoTime = z.iso.datetime({ offset: true });

export const publicSlotSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  description: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  durationMinutes: z.number().int(),
  pricePaise: z.number().int(),
  currency: z.literal('INR'),
});
export type PublicSlot = z.infer<typeof publicSlotSchema>;

export const slotListSchema = z.object({
  items: z.array(publicSlotSchema),
  nextCursor: z.string().nullable(),
});
export type SlotList = z.infer<typeof slotListSchema>;

export const slotDetailsSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000).default(''),
  /** Any ISO 8601 time with an offset; stored as UTC. */
  startsAt: isoTime,
  durationMinutes: z.number().int().min(MIN_SESSION_MINUTES).max(MAX_SESSION_MINUTES),
  pricePaise: z.number().int().min(MIN_PRICE_PAISE).max(MAX_PRICE_PAISE),
});
export type SlotDetails = z.infer<typeof slotDetailsSchema>;
/** Written out, not `.partial()`: a default on `description` would blank it on every other edit. */
export const slotUpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(5000).optional(),
  startsAt: isoTime.optional(),
  durationMinutes: z.number().int().min(MIN_SESSION_MINUTES).max(MAX_SESSION_MINUTES).optional(),
  pricePaise: z.number().int().min(MIN_PRICE_PAISE).max(MAX_PRICE_PAISE).optional(),
});
export type SlotUpdate = z.infer<typeof slotUpdateSchema>;
export const cancelSlotSchema = z.object({ reason: z.string().trim().max(500).default('') });

export const adminSlotSchema = publicSlotSchema.extend({
  status: z.enum(['OPEN', 'CANCELLED']),
  cancelReason: z.string().nullable(),
  /** HELD (unpaid hold), BOOKED (paid) or null. */
  booking: z.enum(['HELD', 'BOOKED']).nullable(),
});
export type AdminSlot = z.infer<typeof adminSlotSchema>;
export const adminSlotListSchema = z.object({
  items: z.array(adminSlotSchema),
  nextCursor: z.string().nullable(),
});
export type AdminSlotList = z.infer<typeof adminSlotListSchema>;

/** The browser makes this a random UUID, once per checkout, and reuses it on every retry. */
export const idempotencyKeySchema = z.uuid();

export const createSessionOrderSchema = z.object({
  slotId: z.uuid(),
  email: z.string().trim().pipe(z.email().max(254)),
});
export type CreateSessionOrder = z.infer<typeof createSessionOrderSchema>;

export const bookingStateSchema = z.enum([
  'HELD', // unpaid, slot reserved until holdExpiresAt
  'CONFIRMED', // paid
  'EXPIRED', // hold ran out, nothing paid
  'REFUND_DUE', // paid but the slot could not be given; the seller refunds
  'CANCELLED', // seller cancelled a paid session; refund is due
  'REFUNDED',
]);
export type BookingState = z.infer<typeof bookingStateSchema>;

export const bookingSchema = z.object({
  orderId: z.uuid(),
  state: bookingStateSchema,
  amountPaise: z.number().int(),
  holdExpiresAt: z.string().nullable(),
  slot: publicSlotSchema.pick({
    id: true,
    title: true,
    startsAt: true,
    endsAt: true,
    durationMinutes: true,
  }),
  /** The room exists on the video provider. */
  roomReady: z.boolean(),
  joinOpensAt: z.string(),
  canJoinNow: z.boolean(),
});
export type Booking = z.infer<typeof bookingSchema>;

/** Sent once per order request. The token is the same on every replay of the same key. */
export const createdSessionOrderSchema = bookingSchema.extend({ accessToken: z.string() });
export type CreatedSessionOrder = z.infer<typeof createdSessionOrderSchema>;

export const joinResponseSchema = z.object({
  roomUrl: z.url(),
  token: z.string(),
  expiresAt: z.string(),
});
export type JoinResponse = z.infer<typeof joinResponseSchema>;

export const adminBookingSchema = z.object({
  orderId: z.uuid(),
  state: bookingStateSchema,
  buyerEmail: z.string(),
  amountPaise: z.number().int(),
  paidAt: z.string().nullable(),
  roomStatus: z.enum(['PENDING', 'READY', 'DELETE_PENDING', 'DELETED', 'FAILED']).nullable(),
  slot: publicSlotSchema.pick({
    id: true,
    title: true,
    startsAt: true,
    endsAt: true,
    durationMinutes: true,
  }),
});
export type AdminBooking = z.infer<typeof adminBookingSchema>;
export const adminBookingListSchema = z.object({
  items: z.array(adminBookingSchema),
  nextCursor: z.string().nullable(),
});
export type AdminBookingList = z.infer<typeof adminBookingListSchema>;

export const refundDueSchema = z.object({
  paymentId: z.uuid(),
  orderId: z.uuid(),
  buyerEmail: z.string(),
  amountPaise: z.number().int(),
  reason: z.string(),
  slotTitle: z.string().nullable(),
  slotStartsAt: z.string().nullable(),
  since: z.string(),
});
export type RefundDue = z.infer<typeof refundDueSchema>;
export const refundDueListSchema = z.object({
  items: z.array(refundDueSchema),
  totalPaise: z.number().int(),
});
export type RefundDueList = z.infer<typeof refundDueListSchema>;

export const sellerAlertSchema = z.object({
  id: z.uuid(),
  kind: z.string(),
  entityType: z.string(),
  entityId: z.uuid(),
  message: z.string(),
  createdAt: z.string(),
});
export type SellerAlert = z.infer<typeof sellerAlertSchema>;
export const sellerAlertListSchema = z.object({ items: z.array(sellerAlertSchema) });
export type SellerAlertList = z.infer<typeof sellerAlertListSchema>;
