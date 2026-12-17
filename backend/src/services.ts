import type { FastifyBaseLogger } from 'fastify';
import type { Env } from './config/env.js';
import type { PrismaClient } from './generated/prisma/client.js';
import type { ObjectStorage } from './lib/object-storage.js';
import { createAuthService, type AuthService } from './modules/auth/auth.service.js';
import { createDocumentsRepository } from './modules/documents/documents.repository.js';
import {
  createDocumentsService,
  type DocumentsService,
} from './modules/documents/documents.service.js';
import { createLibreOfficeConverter, type Converter } from './modules/previews/convert.js';
import {
  createPreviewWorker,
  CONVERSION_TIMEOUT_MS,
  RENDER_TIMEOUT_MS,
  type PreviewWorker,
} from './modules/previews/preview.worker.js';
import { createWorkerRenderer, type Renderer } from './modules/previews/render.js';
import { fulfilOrder, recordRefund, type VerifiedPayment } from './modules/orders/fulfil.js';
import {
  createBookingsService,
  type BookingsService,
} from './modules/sessions/bookings.service.js';
import { createRoomWorker, type RoomWorker } from './modules/sessions/rooms.worker.js';
import { createSlotsService, type SlotsService } from './modules/sessions/slots.service.js';
import { createDailyProvider } from './modules/video/daily.provider.js';
import { createFakeVideoProvider } from './modules/video/fake.provider.js';
import type { VideoProvider } from './modules/video/provider.js';
import { createUploadsService, type UploadsService } from './modules/uploads/uploads.service.js';

export interface AppServices {
  auth: AuthService;
  documents: DocumentsService;
  uploads: UploadsService;
  previewWorker: PreviewWorker;
  slots: SlotsService;
  bookings: BookingsService;
  roomWorker: RoomWorker;
  video: VideoProvider;
  /** The single path that makes an order PAID, and the one that records a refund. */
  orders: {
    fulfil(
      orderId: string,
      payment: VerifiedPayment,
      source: Parameters<typeof fulfilOrder>[3],
    ): ReturnType<typeof fulfilOrder>;
    recordRefund(
      paymentId: string,
      totalRefundedPaise: number,
      source: Parameters<typeof fulfilOrder>[3],
    ): ReturnType<typeof recordRefund>;
  };
}

export interface ServiceDeps {
  prisma: PrismaClient;
  storage: ObjectStorage;
  logger: FastifyBaseLogger;
  env: Pick<
    Env,
    | 'ADMIN_PASSWORD_HASH'
    | 'SESSION_SECRET'
    | 'MAX_UPLOAD_BYTES'
    | 'SOFFICE_PATH'
    | 'ORDER_TOKEN_SECRET'
  > &
    Partial<
      Pick<
        Env,
        | 'VIDEO_PROVIDER'
        | 'DAILY_API_KEY'
        | 'DAILY_DOMAIN'
        | 'SESSION_HOLD_MINUTES'
        | 'SESSION_MIN_LEAD_MINUTES'
        | 'SESSION_JOIN_EARLY_MINUTES'
      >
    >;
  /** Replaceable in tests. */
  video?: VideoProvider;
  convert?: Converter;
  render?: Renderer;
}

export function createServices({
  prisma,
  storage,
  logger,
  env,
  convert,
  render,
  video: videoOverride,
}: ServiceDeps): AppServices {
  const repository = createDocumentsRepository(prisma);
  const previewWorker = createPreviewWorker({
    prisma,
    storage,
    logger,
    convert:
      convert ??
      createLibreOfficeConverter({
        sofficePath: env.SOFFICE_PATH,
        timeoutMs: CONVERSION_TIMEOUT_MS,
      }),
    render: render ?? createWorkerRenderer({ timeoutMs: RENDER_TIMEOUT_MS, maxHeapMb: 768 }),
    maxOriginalBytes: env.MAX_UPLOAD_BYTES,
  });
  const minLeadMinutes = env.SESSION_MIN_LEAD_MINUTES ?? 30;
  const joinEarlyMinutes = env.SESSION_JOIN_EARLY_MINUTES ?? 10;
  let video = videoOverride;
  if (!video) {
    video =
      env.VIDEO_PROVIDER === 'daily' && env.DAILY_API_KEY && env.DAILY_DOMAIN
        ? createDailyProvider({ apiKey: env.DAILY_API_KEY, domain: env.DAILY_DOMAIN })
        : createFakeVideoProvider();
  }
  const roomWorker = createRoomWorker({ prisma, video, logger, joinEarlyMinutes });
  const wakeRooms = (): void => {
    roomWorker.wake();
  };
  return {
    slots: createSlotsService({ prisma, logger, minLeadMinutes, onRoomWork: wakeRooms }),
    bookings: createBookingsService({
      prisma,
      logger,
      video,
      orderTokenSecret: env.ORDER_TOKEN_SECRET,
      holdMinutes: env.SESSION_HOLD_MINUTES ?? 10,
      minLeadMinutes,
      joinEarlyMinutes,
      onRoomWork: wakeRooms,
    }),
    roomWorker,
    video,
    orders: {
      fulfil: (orderId, payment, source) =>
        fulfilOrder({ prisma, logger }, orderId, payment, source),
      recordRefund: (paymentId, total, source) =>
        recordRefund({ prisma }, paymentId, total, source),
    },
    auth: createAuthService({
      prisma,
      passwordHash: env.ADMIN_PASSWORD_HASH,
      sessionSecret: env.SESSION_SECRET,
    }),
    documents: createDocumentsService({ repository, storage }),
    uploads: createUploadsService({
      prisma,
      storage,
      documents: repository,
      logger,
      maxOriginalBytes: env.MAX_UPLOAD_BYTES,
      onPreviewQueued: () => {
        previewWorker.wake();
      },
    }),
    previewWorker,
  };
}
