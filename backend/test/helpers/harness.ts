import { Writable } from 'node:stream';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { AdminDocument } from '@docstore/shared';
import { buildApp } from '../../src/app.js';
import type { Database } from '../../src/lib/db.js';
import { createLogger } from '../../src/lib/logger.js';
import { hashPassword } from '../../src/modules/auth/password.js';
import type { Converter } from '../../src/modules/previews/convert.js';
import { createWorkerRenderer } from '../../src/modules/previews/render.js';
import { createServices, type AppServices } from '../../src/services.js';
import type { TestDatabase } from './db.js';
import { makePdf } from './fixtures.js';
import { createFakeStorage, type FakeStorage } from './storage.js';

export const PASSWORD = 'correct-password-123';
export const ORIGIN = 'http://localhost:5173';
const SESSION_SECRET = 'x'.repeat(40);
let passwordHash: string | undefined;

export interface Session {
  cookie: string;
  csrf: string;
}

export interface UploadInput {
  purpose?: 'ORIGINAL' | 'PREVIEW_SELLER' | 'SAMPLE';
  fileName: string;
  content: Buffer;
  documentId?: string;
  details?: { title?: string; pricePaise?: number; description?: string };
  /** Declared size, when it should differ from the real one. */
  declaredSize?: number;
}

/** Either a document (status 200) or an error. Typed loosely: tests check the status first. */
export interface UploadResult {
  status: number;
  body: { document: AdminDocument; error: { code: string; message: string } };
}

export interface Harness {
  app: FastifyInstance;
  services: AppServices;
  storage: FakeStorage;
  conversions: { extension: string; size: number }[];
  setConverter(convert: Converter): void;
  logs(): string;
  login(): Promise<Session>;
  admin(
    session: Session,
    method: 'GET' | 'POST',
    url: string,
    payload?: unknown,
  ): Promise<LightMyRequestResponse>;
  /** Runs the whole upload flow the browser would. */
  upload(session: Session, input: UploadInput): Promise<UploadResult>;
  /** Runs the preview worker until it has nothing left. */
  drainPreviews(): Promise<string[]>;
}

export async function createHarness(
  db: TestDatabase,
  options: { trustProxy?: string } = {},
): Promise<Harness> {
  passwordHash ??= await hashPassword(PASSWORD);
  const storage = createFakeStorage();
  let logs = '';
  const logger = createLogger(
    { LOG_LEVEL: 'debug', NODE_ENV: 'test' },
    new Writable({
      write(chunk: Buffer, _e, cb) {
        logs += chunk.toString();
        cb();
      },
    }),
  );
  const conversions: Harness['conversions'] = [];
  let convert: Converter = (input, extension) => {
    conversions.push({ extension, size: input.length });
    return Promise.resolve(makePdf(2));
  };
  const services = createServices({
    prisma: db.prisma,
    storage,
    logger,
    env: {
      ADMIN_PASSWORD_HASH: passwordHash,
      SESSION_SECRET,
      MAX_UPLOAD_BYTES: 50 * 1024 * 1024,
      SOFFICE_PATH: 'soffice',
    },
    convert: (input, extension) => convert(input, extension),
    render: createWorkerRenderer({ timeoutMs: 30_000, maxHeapMb: 768 }),
  });
  const app = await buildApp({
    env: {
      FRONTEND_ORIGIN: ORIGIN,
      TRUST_PROXY: options.trustProxy ?? '',
      NODE_ENV: 'test',
      ADMIN_IP_HOPS: 2,
      PUBLIC_IP_HOPS: 1,
    },
    db: {
      prisma: db.prisma,
      ping: () => Promise.resolve(),
      close: () => Promise.resolve(),
    } as Database,
    logger,
    services,
  });

  const harness: Harness = {
    app,
    services,
    storage,
    conversions,
    setConverter(next) {
      convert = next;
    },
    logs: () => logs,
    async login() {
      const response = await app.inject({
        method: 'POST',
        url: '/admin/login',
        headers: { origin: ORIGIN },
        payload: { password: PASSWORD },
      });
      if (response.statusCode !== 200) {
        throw new Error(`login failed: ${response.statusCode} ${response.body}`);
      }
      const cookie = response.cookies[0];
      return {
        cookie: `${cookie?.name}=${cookie?.value}`,
        csrf: (response.json() as { csrfToken: string }).csrfToken,
      };
    },
    admin(session, method, url, payload) {
      return app.inject({
        method,
        url,
        headers: { cookie: session.cookie, origin: ORIGIN, 'x-csrf-token': session.csrf },
        ...(payload !== undefined ? { payload: payload as object } : {}),
      });
    },
    async upload(session, input) {
      const purpose = input.purpose ?? 'ORIGINAL';
      const requested = await harness.admin(session, 'POST', '/admin/uploads', {
        purpose,
        fileName: input.fileName,
        size: input.declaredSize ?? input.content.length,
        ...(input.documentId ? { documentId: input.documentId } : {}),
      });
      if (requested.statusCode !== 200) {
        return { status: requested.statusCode, body: requested.json<UploadResult['body']>() };
      }
      const signed = requested.json() as { uploadId: string; url: string };
      storage.browserUpload(signed.url, input.content);
      const done = await harness.admin(
        session,
        'POST',
        `/admin/uploads/${signed.uploadId}/complete`,
        {
          ...(purpose === 'ORIGINAL'
            ? { title: 'A document', pricePaise: 4900, ...input.details }
            : {}),
        },
      );
      return { status: done.statusCode, body: done.json<UploadResult['body']>() };
    },
    async drainPreviews() {
      const outcomes: string[] = [];
      for (let i = 0; i < 20; i++) {
        const outcome = await services.previewWorker.runOnce();
        if (outcome === 'idle') break;
        outcomes.push(outcome);
      }
      return outcomes;
    },
  };
  return harness;
}
