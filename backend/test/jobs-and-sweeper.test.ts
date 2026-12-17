import { describe, expect, it } from 'vitest';
import { createUploadsService } from '../src/modules/uploads/uploads.service.js';
import { makeDocx, makePdf } from './helpers/fixtures.js';
import { ORIGIN } from './helpers/harness.js';
import { useSuite } from './helpers/suite.js';

const s = useSuite();
const doc = (id: string) => s.db.prisma.document.findUniqueOrThrow({ where: { id } });

describe('background preview jobs', () => {
  it('recovers a stuck job, and fails it for good after the maximum attempts', async () => {
    const { body } = await s.h.upload(s.session, { fileName: 'a.pdf', content: makePdf(2) });
    const id = body.document.id as string;
    const stick = (attempts: number) =>
      s.db.pg.query(
        `UPDATE documents SET preview_status='PROCESSING', preview_started_at = now() - interval '10 minutes', preview_attempts=$2 WHERE id=$1`,
        [id, attempts],
      );

    await stick(1);
    expect(await s.h.drainPreviews()).toEqual(['done']);
    expect(await doc(id)).toMatchObject({ previewStatus: 'READY', previewAttempts: 2 });

    await s.db.pg.query(
      `UPDATE documents SET preview_status='PENDING', preview_attempts=0 WHERE id=$1`,
      [id],
    );
    await stick(3);
    expect(await s.h.drainPreviews()).toEqual([]);
    expect(await doc(id)).toMatchObject({
      previewStatus: 'FAILED',
      previewError: expect.stringMatching(/several attempts/),
    });
  });

  it('does not touch a job that is still within the time limit', async () => {
    const { body } = await s.h.upload(s.session, { fileName: 'a.pdf', content: makePdf(2) });
    await s.db.pg.query(
      `UPDATE documents SET preview_status='PROCESSING', preview_started_at = now(), preview_attempts=1 WHERE id=$1`,
      [body.document.id],
    );
    expect(await s.h.drainPreviews()).toEqual([]);
    expect(await doc(body.document.id)).toMatchObject({ previewStatus: 'PROCESSING' });
  });

  it('retries a temporary failure, then gives up with a reason, and can be asked again', async () => {
    const { body } = await s.h.upload(s.session, { fileName: 'a.docx', content: makeDocx() });
    s.h.setConverter(() => Promise.reject(new Error('boom')));
    expect(await s.h.drainPreviews()).toEqual(['retry', 'retry', 'failed']);
    expect(await doc(body.document.id)).toMatchObject({
      previewStatus: 'FAILED',
      previewAttempts: 3,
    });

    s.h.setConverter(() => Promise.resolve(makePdf(1)));
    expect(
      (await s.h.admin(s.session, 'POST', `/admin/documents/${body.document.id}/retry-preview`))
        .statusCode,
    ).toBe(200);
    expect(await s.h.drainPreviews()).toEqual(['done']);
    expect(
      (await s.h.admin(s.session, 'POST', `/admin/documents/${body.document.id}/retry-preview`))
        .statusCode,
    ).toBe(409);
  });

  it('a result from a job that was already recovered is thrown away', async () => {
    const { body } = await s.h.upload(s.session, { fileName: 'a.docx', content: makeDocx() });
    const id = body.document.id as string;
    // While "converting", the job is declared dead and a second attempt takes over.
    s.h.setConverter(async () => {
      await s.db.pg.query(
        `UPDATE documents SET preview_started_at = now() - interval '10 minutes' WHERE id=$1`,
        [id],
      );
      await s.h.services.previewWorker.recoverStale();
      await s.db.pg.query(
        `UPDATE documents SET preview_status='PROCESSING', preview_started_at=now(), preview_attempts=2 WHERE id=$1`,
        [id],
      );
      return makePdf(1);
    });
    expect(await s.h.services.previewWorker.runOnce()).toBe('done');
    expect(await doc(id)).toMatchObject({ previewStatus: 'PROCESSING', previewAttempts: 2 });
    expect(
      await s.db.prisma.documentFile.count({ where: { documentId: id, role: 'PREVIEW_AUTO' } }),
    ).toBe(0);
    expect([...s.h.storage.objects.keys()].filter((k) => k.startsWith('previews/'))).toEqual([]);
  });

  it('only one conversion can be running at a time', async () => {
    const a = await s.h.upload(s.session, { fileName: 'a.pdf', content: makePdf(1) });
    await s.h.upload(s.session, { fileName: 'b.pdf', content: makePdf(1) });
    await s.db.pg.query(
      `UPDATE documents SET preview_status='PROCESSING', preview_started_at = now(), preview_attempts=1 WHERE id=$1`,
      [a.body.document.id],
    );
    expect(await s.h.services.previewWorker.runOnce()).toBe('idle');
    expect(await s.db.prisma.document.count({ where: { previewStatus: 'PENDING' } })).toBe(1);
  });

  it('regenerating a preview replaces the old image and deletes it', async () => {
    const { body } = await s.h.upload(s.session, { fileName: 'a.pdf', content: makePdf(2) });
    await s.h.drainPreviews();
    const first = await s.db.prisma.documentFile.findUniqueOrThrow({
      where: { documentId_role: { documentId: body.document.id, role: 'PREVIEW_AUTO' } },
    });
    await s.db.pg.query(`UPDATE documents SET preview_status='PENDING' WHERE id=$1`, [
      body.document.id,
    ]);
    await s.h.drainPreviews();
    expect(s.h.storage.objects.has(first.storageKey)).toBe(false);
    expect(await s.db.prisma.documentFile.count({ where: { role: 'PREVIEW_AUTO' } })).toBe(1);
  });
});

describe('abandoned uploads and the sweeper', () => {
  const sweeperAt = (offsetMs: number) =>
    createUploadsService({
      prisma: s.db.prisma,
      storage: s.h.storage,
      logger: s.h.app.log,
      maxOriginalBytes: 50e6,
      now: () => Date.now() + offsetMs,
      documents: {} as never,
    });

  it('removes an upload that was never completed, once it has expired', async () => {
    const requested = (
      await s.h.admin(s.session, 'POST', '/admin/uploads', {
        purpose: 'ORIGINAL',
        fileName: 'a.pdf',
        size: 20,
      })
    ).json() as { url: string };
    s.h.storage.browserUpload(requested.url, Buffer.alloc(20));
    expect(s.h.storage.objects.size).toBe(1);
    expect((await sweeperAt(5 * 60_000).sweep()).deleted).toBe(0);
    expect((await sweeperAt(60 * 60_000).sweep()).deleted).toBe(1);
    expect(s.h.storage.objects.size).toBe(0);
  });

  it("never deletes an object it did not record, such as another environment's files", async () => {
    s.h.storage.objects.set('originals/other-environment/file', Buffer.from('theirs'));
    s.h.storage.objects.set('tmp/someone-elses-upload', Buffer.from('theirs'));
    await s.h.admin(s.session, 'POST', '/admin/uploads', {
      purpose: 'ORIGINAL',
      fileName: 'a.pdf',
      size: 20,
    });
    expect((await sweeperAt(24 * 3_600_000).sweep()).deleted).toBe(1);
    expect(s.h.storage.objects.has('originals/other-environment/file')).toBe(true);
    expect(s.h.storage.objects.has('tmp/someone-elses-upload')).toBe(true);
  });

  it('keeps an object that became a real file even if its record was left open', async () => {
    const { body } = await s.h.upload(s.session, { fileName: 'a.pdf', content: makePdf(1) });
    await s.db.pg.exec(
      `UPDATE uploads SET status='ISSUED', expires_at = now() - interval '2 hours' WHERE storage_key LIKE 'originals/%'`,
    );
    await sweeperAt(0).sweep();
    const original = await s.db.prisma.documentFile.findUniqueOrThrow({
      where: { documentId_role: { documentId: body.document.id, role: 'ORIGINAL' } },
    });
    expect(s.h.storage.objects.has(original.storageKey)).toBe(true);
    expect(
      await s.db.prisma.upload.findUnique({ where: { storageKey: original.storageKey } }),
    ).toMatchObject({ status: 'DONE' });
  });

  it('removes expired sessions', async () => {
    await s.db.pg.exec(`UPDATE admin_sessions SET expires_at = now() - interval '1 day'`);
    await sweeperAt(0).sweep();
    expect(await s.db.prisma.adminSession.count()).toBe(0);
  });
});

describe('upload limits', () => {
  it('refuses oversize, unknown document and completing twice, and caps open uploads', async () => {
    const unknown = '00000000-0000-4000-8000-000000000000';
    const request = (payload: object) => s.h.admin(s.session, 'POST', '/admin/uploads', payload);
    expect(
      (await request({ purpose: 'ORIGINAL', fileName: 'a.pdf', size: 51 * 1024 * 1024 }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await request({
          purpose: 'PREVIEW_SELLER',
          fileName: 'a.png',
          size: 6 * 1024 * 1024,
          documentId: unknown,
        })
      ).statusCode,
    ).toBe(413);
    expect(
      (await request({ purpose: 'SAMPLE', fileName: 'a.pdf', size: 10, documentId: unknown }))
        .statusCode,
    ).toBe(404);
    expect((await request({ purpose: 'SAMPLE', fileName: 'a.pdf', size: 10 })).statusCode).toBe(
      400,
    );

    const content = makePdf(1);
    const asked = (
      await request({ purpose: 'ORIGINAL', fileName: 'a.pdf', size: content.length })
    ).json() as {
      uploadId: string;
      url: string;
    };
    s.h.storage.browserUpload(asked.url, content);
    const complete = () =>
      s.h.admin(s.session, 'POST', `/admin/uploads/${asked.uploadId}/complete`, {
        title: 'x',
        pricePaise: 4900,
      });
    expect((await complete()).statusCode).toBe(200);
    expect((await complete()).statusCode).toBe(409);

    for (let i = 0; i < 20; i++)
      await request({ purpose: 'ORIGINAL', fileName: 'a.pdf', size: 10 });
    expect((await request({ purpose: 'ORIGINAL', fileName: 'a.pdf', size: 10 })).statusCode).toBe(
      429,
    );
  });

  it('completing before the file arrives asks to wait, and a price is required', async () => {
    const asked = (
      await s.h.admin(s.session, 'POST', '/admin/uploads', {
        purpose: 'ORIGINAL',
        fileName: 'a.pdf',
        size: 10,
      })
    ).json() as {
      uploadId: string;
    };
    const complete = (payload: object) =>
      s.h.admin(s.session, 'POST', `/admin/uploads/${asked.uploadId}/complete`, payload);
    expect((await complete({ title: 'x' })).statusCode).toBe(400);
    expect((await complete({ title: 'x', pricePaise: 4900 })).statusCode).toBe(409);
    // The upload stays open so it can be completed once the file is there.
    expect(await s.db.prisma.upload.findUnique({ where: { id: asked.uploadId } })).toMatchObject({
      status: 'ISSUED',
    });
  });

  it('requires a login to ask for a signed upload at all', async () => {
    expect(
      (
        await s.h.app.inject({
          method: 'POST',
          url: '/admin/uploads',
          headers: { origin: ORIGIN },
          payload: {},
        })
      ).statusCode,
    ).toBe(401);
  });
});
