import { createHash, randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { readAll } from '../../lib/streams.js';
import type { ObjectStorage } from '../../lib/object-storage.js';
import { scrub } from '../../lib/scrub.js';
import { detectFile, extensionOf } from '../files/detect.js';
import { inspectOfficeFile } from '../files/safety.js';
import { bufferReader } from '../../lib/zip.js';
import { ConversionError, type Converter } from './convert.js';
import type { Renderer } from './render.js';

/** A conversion may take this long (see convert.ts and render.ts); a job older than STALE is dead. */
export const CONVERSION_TIMEOUT_MS = 60_000;
export const RENDER_TIMEOUT_MS = 30_000;
export const MAX_ATTEMPTS = 3;
// Longer than both time limits plus downloading the file, so a live job is never recovered.
export const STALE_AFTER_SECONDS = 150;
const POLL_INTERVAL_MS = 5_000;

interface Claimed {
  id: string;
  kind: 'PDF' | 'OFFICE' | 'IMAGE' | 'OTHER';
  attempt: number;
}

type Result =
  { ok: true; pageCount: number; webp: Buffer } | { ok: false; permanent: boolean; reason: string };

export interface PreviewWorkerDeps {
  prisma: PrismaClient;
  storage: ObjectStorage;
  logger: FastifyBaseLogger;
  convert: Converter;
  render: Renderer;
  maxOriginalBytes: number;
  maxAttempts?: number;
  staleAfterSeconds?: number;
}

export function createPreviewWorker(deps: PreviewWorkerDeps) {
  const { prisma, storage, logger, convert, render } = deps;
  const maxAttempts = deps.maxAttempts ?? MAX_ATTEMPTS;
  const staleAfter = deps.staleAfterSeconds ?? STALE_AFTER_SECONDS;
  let running = false;
  const isRunning = (): boolean => running;
  let timer: NodeJS.Timeout | undefined;
  let wakeUp: (() => void) | undefined;
  let loopDone: Promise<void> = Promise.resolve();

  /** Puts jobs whose worker died back in the queue, or fails them after the last attempt. */
  async function recoverStale(): Promise<number> {
    return prisma.$executeRaw`
      UPDATE documents SET
        preview_status = CASE WHEN preview_attempts >= ${maxAttempts} THEN 'FAILED'::preview_status ELSE 'PENDING'::preview_status END,
        preview_error = CASE WHEN preview_attempts >= ${maxAttempts}
          THEN 'Preview generation did not finish after several attempts.' ELSE NULL END,
        preview_started_at = NULL, updated_at = now()
      WHERE preview_status = 'PROCESSING'
        AND preview_started_at < now() - make_interval(secs => ${staleAfter})`;
  }

  async function claim(): Promise<Claimed | null> {
    try {
      const rows = await prisma.$queryRaw<{ id: string; kind: Claimed['kind']; attempt: number }[]>`
        UPDATE documents SET preview_status = 'PROCESSING', preview_started_at = now(),
          preview_attempts = preview_attempts + 1, preview_error = NULL, updated_at = now()
        WHERE id = (SELECT id FROM documents WHERE preview_status = 'PENDING'
                    AND NOT EXISTS (SELECT 1 FROM documents WHERE preview_status = 'PROCESSING')
                    ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING id, kind::text AS kind, preview_attempts AS attempt`;
      return rows[0] ?? null;
    } catch (error) {
      // Two instances claimed at the same moment: the database allows one PROCESSING row,
      // so the loser gets this error and simply waits for its next turn.
      if (/documents_one_processing_idx|duplicate key|23505/.test(String(error))) return null;
      throw error;
    }
  }

  async function generate(job: Claimed): Promise<Result> {
    const original = await prisma.documentFile.findUnique({
      where: { documentId_role: { documentId: job.id, role: 'ORIGINAL' } },
    });
    if (!original) return { ok: false, permanent: true, reason: 'The original file is missing.' };

    const bytes = await readAll(await storage.read(original.storageKey), deps.maxOriginalBytes);
    if (job.kind === 'IMAGE') {
      const out = await render('image', bytes);
      return out.ok ? { ok: true, pageCount: out.pageCount, webp: out.webp } : out;
    }

    let pdf = bytes;
    if (job.kind === 'OFFICE') {
      const extension = extensionOf(original.fileName);
      // Look at the stored file again: never rely on what was true at upload.
      const verdict = await detectFile({
        fileName: original.fileName,
        head: bytes.subarray(0, 65_536),
        reader: bufferReader(bytes),
      });
      if (!verdict.ok) return { ok: false, permanent: true, reason: verdict.reason };
      const inspection = await inspectOfficeFile(bytes, verdict.family);
      if (!inspection.ok) return { ok: false, permanent: true, reason: inspection.reason };
      try {
        pdf = await convert(bytes, extension);
      } catch (error) {
        if (error instanceof ConversionError) {
          return { ok: false, permanent: error.permanent, reason: error.message };
        }
        throw error;
      }
    }
    const out = await render('pdf', pdf);
    return out.ok ? { ok: true, pageCount: out.pageCount, webp: out.webp } : out;
  }

  async function finishFailure(job: Claimed, permanent: boolean, reason: string): Promise<void> {
    const safe = scrub(reason).slice(0, 300);
    await prisma.$executeRaw`
      UPDATE documents SET
        preview_status = CASE WHEN ${permanent} OR preview_attempts >= ${maxAttempts} THEN 'FAILED'::preview_status ELSE 'PENDING'::preview_status END,
        preview_error = CASE WHEN ${permanent} OR preview_attempts >= ${maxAttempts} THEN ${safe} ELSE NULL END,
        preview_started_at = NULL, updated_at = now()
      WHERE id = ${job.id}::uuid AND preview_status = 'PROCESSING' AND preview_attempts = ${job.attempt}`;
  }

  async function finishSuccess(job: Claimed, pageCount: number, webp: Buffer): Promise<void> {
    const key = `previews/${job.id}/${randomUUID()}.webp`;
    // Recorded before the write, so a crash between write and commit is cleaned up by the sweeper.
    await prisma.upload.create({
      data: {
        storageKey: key,
        purpose: 'PREVIEW_AUTO',
        documentId: job.id,
        status: 'ISSUED',
        expiresAt: new Date(Date.now() + 30 * 60_000),
      },
    });
    await storage.put(key, webp, 'image/webp');
    const sha256 = createHash('sha256').update(webp).digest('hex');

    const oldKeys: string[] = [];
    const applied = await prisma.$transaction(async (tx) => {
      // Fence: only the attempt that still owns the job may publish its result.
      const claimedRow = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM documents WHERE id = ${job.id}::uuid AND preview_status = 'PROCESSING'
          AND preview_attempts = ${job.attempt} FOR UPDATE`;
      if (claimedRow.length === 0) return false;
      const previous = await tx.documentFile.findUnique({
        where: { documentId_role: { documentId: job.id, role: 'PREVIEW_AUTO' } },
      });
      if (previous) {
        oldKeys.push(previous.storageKey);
        await tx.documentFile.delete({ where: { id: previous.id } });
      }
      await tx.documentFile.create({
        data: {
          documentId: job.id,
          role: 'PREVIEW_AUTO',
          storageKey: key,
          fileName: 'preview.webp',
          mimeType: 'image/webp',
          sizeBytes: webp.length,
          sha256,
        },
      });
      await tx.document.update({
        where: { id: job.id },
        data: { previewStatus: 'READY', previewError: null, previewStartedAt: null, pageCount },
      });
      await tx.upload.update({ where: { storageKey: key }, data: { status: 'DONE' } });
      return true;
    });

    if (!applied) {
      await storage.delete(key);
      await prisma.upload.update({ where: { storageKey: key }, data: { status: 'ABANDONED' } });
      return;
    }
    for (const old of oldKeys) await retire(old);
  }

  /** Deletes a replaced object now; if that fails the sweeper retries because the record is open. */
  async function retire(key: string): Promise<void> {
    await prisma.upload.upsert({
      where: { storageKey: key },
      create: { storageKey: key, purpose: 'PREVIEW_AUTO', status: 'ISSUED', expiresAt: new Date() },
      update: { status: 'ISSUED', expiresAt: new Date() },
    });
    try {
      await storage.delete(key);
      await prisma.upload.update({ where: { storageKey: key }, data: { status: 'ABANDONED' } });
    } catch (error) {
      logger.warn({ err: error }, 'could not delete a replaced preview; the sweeper will retry');
    }
  }

  /** Does one unit of work. Returns what happened, for tests and the loop. */
  async function runOnce(): Promise<'idle' | 'done' | 'failed' | 'retry'> {
    const recovered = await recoverStale();
    if (recovered > 0) logger.warn({ recovered }, 'recovered stuck preview jobs');
    const job = await claim();
    if (!job) return 'idle';
    try {
      const result = await generate(job);
      if (result.ok) {
        await finishSuccess(job, result.pageCount, result.webp);
        return 'done';
      }
      await finishFailure(job, result.permanent, result.reason);
      return result.permanent || job.attempt >= maxAttempts ? 'failed' : 'retry';
    } catch (error) {
      logger.error({ err: error, documentId: job.id }, 'preview job crashed');
      await finishFailure(job, false, 'The preview could not be generated.');
      return job.attempt >= maxAttempts ? 'failed' : 'retry';
    }
  }

  async function loop(): Promise<void> {
    while (isRunning()) {
      let idle = true;
      try {
        idle = (await runOnce()) === 'idle';
      } catch (error) {
        logger.error({ err: error }, 'preview worker iteration failed');
      }
      if (!isRunning()) break;
      // Go straight on while there is work; otherwise sleep until woken or the interval passes.
      if (idle) {
        await new Promise<void>((resolve) => {
          wakeUp = resolve;
          timer = setTimeout(resolve, POLL_INTERVAL_MS);
          timer.unref();
        });
      }
    }
  }

  return {
    runOnce,
    recoverStale,
    start() {
      if (running) return;
      running = true;
      loopDone = loop();
    },
    wake() {
      wakeUp?.();
    },
    async stop() {
      running = false;
      clearTimeout(timer);
      wakeUp?.();
      await loopDone;
    },
  };
}

export type PreviewWorker = ReturnType<typeof createPreviewWorker>;
