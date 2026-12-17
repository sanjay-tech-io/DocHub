import {
  cancelSlotSchema,
  completeUploadSchema,
  slotDetailsSchema,
  slotUpdateSchema,
  documentDetailsSchema,
  loginRequestSchema,
  requestUploadSchema,
  type SessionResponse,
} from '@docstore/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { resolveClientAddress } from '../../lib/client-ip.js';
import type { AuthService } from '../auth/auth.service.js';
import { SESSION_LIFETIME_MS } from '../auth/auth.service.js';
import type { DocumentsService } from '../documents/documents.service.js';
import type { UploadsService } from '../uploads/uploads.service.js';
import type { BookingsService } from '../sessions/bookings.service.js';
import type { SlotsService } from '../sessions/slots.service.js';
import { recordRefund } from '../orders/fulfil.js';
import type { PrismaClient } from '../../generated/prisma/client.js';

const idParams = z.object({ id: z.uuid() });
const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(60).default(24),
  cursor: z.string().max(200).optional(),
});

export interface AdminRouteDeps {
  auth: AuthService;
  documents: DocumentsService;
  uploads: UploadsService;
  slots: SlotsService;
  bookings: BookingsService;
  /** Only set when the test payment stub is on. */
  devStub?: { prisma: PrismaClient };
  frontendOrigin: string;
  production: boolean;
  trustProxy: boolean;
  adminIpHops: number;
}

export function sessionCookieName(production: boolean): string {
  // The __Host- prefix makes the browser insist on Secure, Path=/ and no Domain.
  return production ? '__Host-docstore_session' : 'docstore_session';
}

export function registerAdminRoutes(app: FastifyInstance, deps: AdminRouteDeps): void {
  const cookieName = sessionCookieName(deps.production);

  app.register(
    (admin, _options, done) => {
      admin.addHook('onRequest', (_request, reply, done) => {
        void reply.header('cache-control', 'no-store');
        done();
      });

      /** Refuses a state-changing request that did not come from our own site. */
      function checkOrigin(request: FastifyRequest): void {
        if (request.method === 'GET' || request.method === 'HEAD') return;
        if (request.headers.origin !== deps.frontendOrigin) {
          throw new AppError(403, 'BAD_ORIGIN', 'The request did not come from this site.');
        }
      }

      admin.post(
        '/login',
        { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
        async (request, reply) => {
          checkOrigin(request);
          const { password } = loginRequestSchema.parse(request.body);
          const address = resolveClientAddress(request, {
            behindProxy: deps.trustProxy,
            hops: deps.adminIpHops,
          });
          request.log.debug({ client: address.client, peer: address.peer }, 'admin login attempt');
          try {
            const { token, expiresAt } = await deps.auth.login(password, address);
            void reply.setCookie(cookieName, token, {
              httpOnly: true,
              secure: deps.production,
              sameSite: 'lax',
              path: '/',
              maxAge: Math.floor(SESSION_LIFETIME_MS / 1000),
              expires: expiresAt,
            });
            return { csrfToken: deps.auth.csrfFor(token) } satisfies SessionResponse;
          } catch (error) {
            if (error instanceof AppError && error.statusCode === 429) {
              void reply.header('retry-after', String(Math.max(1, deps.auth.retryAfter(address))));
            }
            throw error;
          }
        },
      );

      // Everything below needs a valid session and, for writes, a matching CSRF token.
      admin.register((protectedRoutes, _o, protectedDone) => {
        const token = (request: FastifyRequest): string | undefined => request.cookies[cookieName];

        protectedRoutes.addHook('preHandler', async (request: FastifyRequest) => {
          checkOrigin(request);
          const session = await deps.auth.authenticate(token(request));
          if (!session) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
          if (request.method !== 'GET' && request.method !== 'HEAD') {
            const supplied = request.headers['x-csrf-token'];
            if (
              !deps.auth.csrfMatches(
                token(request) as string,
                typeof supplied === 'string' ? supplied : undefined,
              )
            ) {
              throw new AppError(
                403,
                'BAD_CSRF',
                'The request could not be verified. Reload the page.',
              );
            }
          }
        });

        protectedRoutes.get('/session', (request) => ({
          csrfToken: deps.auth.csrfFor(token(request) as string),
        }));

        protectedRoutes.post('/logout', async (request, reply) => {
          await deps.auth.logout(token(request) as string);
          void reply.clearCookie(cookieName, { path: '/' });
          return reply.code(204).send();
        });

        protectedRoutes.post('/uploads', async (request) =>
          deps.uploads.requestUpload(requestUploadSchema.parse(request.body)),
        );

        protectedRoutes.post('/uploads/:id/complete', async (request) => {
          const { id } = idParams.parse(request.params);
          const document = await deps.uploads.completeUpload(
            id,
            completeUploadSchema.parse(request.body ?? {}),
          );
          return { document };
        });

        protectedRoutes.get('/documents', async (request) => {
          const { limit, cursor } = listQuery.parse(request.query);
          return deps.documents.listAdmin(limit, cursor);
        });

        protectedRoutes.get('/documents/:id', async (request) =>
          deps.documents.getAdmin(idParams.parse(request.params).id),
        );

        protectedRoutes.post('/documents/:id', async (request) => {
          const { id } = idParams.parse(request.params);
          return deps.documents.updateDetails(
            id,
            documentDetailsSchema.partial().parse(request.body),
          );
        });

        protectedRoutes.post('/documents/:id/publish', async (request) =>
          deps.documents.publish(idParams.parse(request.params).id),
        );
        protectedRoutes.post('/documents/:id/archive', async (request) =>
          deps.documents.archive(idParams.parse(request.params).id),
        );
        protectedRoutes.post('/documents/:id/retry-preview', async (request) =>
          deps.documents.retryPreview(idParams.parse(request.params).id),
        );

        protectedRoutes.get('/documents/:id/preview', async (request, reply) => {
          const url = await deps.documents.previewUrl(idParams.parse(request.params).id, false);
          return reply.redirect(url, 302);
        });
        protectedRoutes.get('/documents/:id/sample', async (request, reply) => {
          const url = await deps.documents.sampleUrl(idParams.parse(request.params).id, false);
          return reply.redirect(url, 302);
        });

        // --- Video sessions ---
        const orderParams = z.object({ orderId: z.uuid() });
        const slotList = z.object({
          limit: z.coerce.number().int().min(1).max(60).default(30),
          cursor: z.string().max(200).optional(),
        });

        protectedRoutes.get('/slots', async (request) => {
          const { limit, cursor } = slotList.parse(request.query);
          return deps.slots.listAdmin(limit, cursor);
        });
        protectedRoutes.post('/slots', async (request) =>
          deps.slots.create(slotDetailsSchema.parse(request.body)),
        );
        protectedRoutes.post('/slots/:id', async (request) =>
          deps.slots.update(
            idParams.parse(request.params).id,
            slotUpdateSchema.parse(request.body),
          ),
        );
        protectedRoutes.post('/slots/:id/cancel', async (request) =>
          deps.slots.cancel(
            idParams.parse(request.params).id,
            cancelSlotSchema.parse(request.body ?? {}).reason,
          ),
        );
        protectedRoutes.get('/bookings', async (request) => {
          const query = slotList
            .extend({ when: z.enum(['upcoming', 'past']).default('upcoming') })
            .parse(request.query);
          return deps.bookings.listBookings(query.when, query.limit, query.cursor);
        });
        protectedRoutes.post('/bookings/:orderId/join', async (request) =>
          deps.bookings.joinAsSeller(orderParams.parse(request.params).orderId),
        );
        protectedRoutes.post('/bookings/:orderId/retry-room', async (request, reply) => {
          await deps.bookings.retryRoom(orderParams.parse(request.params).orderId);
          return reply.code(204).send();
        });
        // Money the seller still has to pay back. An entry disappears when its refund is recorded.
        protectedRoutes.get('/refunds-due', async () => deps.bookings.refundsDue());
        protectedRoutes.get('/alerts', async () => ({ items: await deps.bookings.alerts() }));
        protectedRoutes.post('/alerts/:id/ack', async (request, reply) => {
          await deps.bookings.acknowledgeAlert(idParams.parse(request.params).id);
          return reply.code(204).send();
        });

        if (deps.devStub) {
          const stub = deps.devStub;
          // TEST ONLY: records a full refund the way the Razorpay refund webhook will in Phase 3.
          protectedRoutes.post('/dev/payments/:id/refund', async (request) => {
            const { id } = idParams.parse(request.params);
            const rows = await stub.prisma.$queryRaw<{ amount_paise: number }[]>`
              SELECT amount_paise FROM payments WHERE id = ${id}::uuid`;
            if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'Resource not found.');
            return recordRefund(stub, id, rows[0].amount_paise, 'ADMIN');
          });
        }
        protectedDone();
      });
      done();
    },
    { prefix: '/admin' },
  );
}
