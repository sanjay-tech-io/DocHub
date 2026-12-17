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
import { createUploadsService, type UploadsService } from './modules/uploads/uploads.service.js';

export interface AppServices {
  auth: AuthService;
  documents: DocumentsService;
  uploads: UploadsService;
  previewWorker: PreviewWorker;
}

export interface ServiceDeps {
  prisma: PrismaClient;
  storage: ObjectStorage;
  logger: FastifyBaseLogger;
  env: Pick<Env, 'ADMIN_PASSWORD_HASH' | 'SESSION_SECRET' | 'MAX_UPLOAD_BYTES' | 'SOFFICE_PATH'>;
  /** Replaceable in tests. */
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
  return {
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
