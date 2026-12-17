import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { PREVIEW_CACHE_SECONDS } from './preview-url.js';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, type DocumentsService } from './documents.service.js';

const idParams = z.object({ id: z.uuid() });
const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().max(200).optional(),
});

/** Catalog data may be cached: the price shown here is never what a payment is charged. */
const CATALOG_CACHE = `public, max-age=30, stale-while-revalidate=60`;

export function registerDocumentRoutes(app: FastifyInstance, service: DocumentsService): void {
  // The site is on another origin, so images and downloads must be allowed to cross it.
  app.addHook('onRequest', (request, reply, done) => {
    if (request.url.startsWith('/documents')) {
      void reply.header('cross-origin-resource-policy', 'cross-origin');
    }
    done();
  });

  app.get('/documents', async (request, reply) => {
    const { limit, cursor } = listQuery.parse(request.query);
    void reply.header('cache-control', CATALOG_CACHE);
    return service.list(limit, cursor);
  });

  app.get('/documents/:id', async (request, reply) => {
    const { id } = idParams.parse(request.params);
    void reply.header('cache-control', CATALOG_CACHE);
    return service.get(id);
  });

  app.get('/documents/:id/preview', async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const url = await service.previewUrl(id, true);
    // The signed URL outlives this cache lifetime by more than an hour (see preview-url.ts).
    void reply.header('cache-control', `public, max-age=${PREVIEW_CACHE_SECONDS}`);
    return reply.redirect(url, 302);
  });

  app.get('/documents/:id/sample', async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const url = await service.sampleUrl(id, true);
    void reply.header('cache-control', 'no-store');
    return reply.redirect(url, 302);
  });
}
