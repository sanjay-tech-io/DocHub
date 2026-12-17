import sharp from 'sharp';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  makeDocx,
  makeHugePng,
  makeJpeg,
  makeOdt,
  makePdf,
  makePng,
  makeZip,
} from './helpers/fixtures.js';
import { isWebp, useSuite } from './helpers/suite.js';

const s = useSuite();

const doc = (id: string) => s.db.prisma.document.findUniqueOrThrow({ where: { id } });

async function previewOf(id: string): Promise<Buffer> {
  const file = await s.db.prisma.documentFile.findUniqueOrThrow({
    where: { documentId_role: { documentId: id, role: 'PREVIEW_AUTO' } },
  });
  return s.h.storage.objects.get(file.storageKey) as Buffer;
}

describe('every file type becomes a WebP preview rendered from page 1', () => {
  it('multi-page PDF: page count recorded, original stored untouched', async () => {
    const content = makePdf(3);
    const { status, body } = await s.h.upload(s.session, { fileName: 'guide.pdf', content });
    expect(status).toBe(200);
    expect(body.document).toMatchObject({ kind: 'PDF', previewStatus: 'PENDING', status: 'DRAFT' });
    expect(await s.h.drainPreviews()).toEqual(['done']);

    const saved = await doc(body.document.id);
    expect(saved).toMatchObject({ previewStatus: 'READY', pageCount: 3 });
    expect(isWebp(await previewOf(saved.id))).toBe(true);
    const original = await s.db.prisma.documentFile.findUniqueOrThrow({
      where: { documentId_role: { documentId: saved.id, role: 'ORIGINAL' } },
    });
    expect(original.storageKey).toMatch(/^originals\//);
    expect(s.h.storage.objects.get(original.storageKey)).toEqual(content);
  });

  it('one-page PDF: cropped, so only part of the page is shown', async () => {
    const one = await s.h.upload(s.session, { fileName: 'one.pdf', content: makePdf(1) });
    const many = await s.h.upload(s.session, { fileName: 'many.pdf', content: makePdf(2) });
    await s.h.drainPreviews();
    const single = await sharp(await previewOf(one.body.document.id)).metadata();
    const multi = await sharp(await previewOf(many.body.document.id)).metadata();
    expect(single.format).toBe('webp');
    expect(single.height).toBeLessThan((multi.height as number) * 0.7);
    expect(await doc(one.body.document.id)).toMatchObject({ pageCount: 1, previewStatus: 'READY' });
  });

  it('image: small, watermarked WebP, never the original', async () => {
    const png = await makePng(2000, 3000);
    const { body } = await s.h.upload(s.session, { fileName: 'photo.png', content: png });
    await s.h.drainPreviews();
    const preview = await previewOf(body.document.id);
    expect(isWebp(preview)).toBe(true);
    expect(preview.length).toBeLessThan(png.length);
    expect((await sharp(preview).metadata()).width).toBeLessThanOrEqual(900);
    expect(preview.equals(png)).toBe(false);
    expect(
      (await s.h.upload(s.session, { fileName: 'p.jpg', content: await makeJpeg() })).status,
    ).toBe(200);
  });

  it('Word, OpenDocument, text and CSV go through the converter with a safe extension', async () => {
    const files: [string, Buffer][] = [
      ['a.docx', makeDocx()],
      ['b.odt', makeOdt()],
      ['c.txt', Buffer.from('plain text\n')],
      ['d.csv', Buffer.from('a,b\n1,2\n')],
    ];
    for (const [fileName, content] of files) {
      expect((await s.h.upload(s.session, { fileName, content })).status, fileName).toBe(200);
    }
    expect(await s.h.drainPreviews()).toEqual(['done', 'done', 'done', 'done']);
    expect(s.h.conversions.map((c) => c.extension).sort()).toEqual(['csv', 'docx', 'odt', 'txt']);
  });

  it('other files get no automatic preview and can be published at once', async () => {
    const { body } = await s.h.upload(s.session, {
      fileName: 'bundle.zip',
      content: makeZip([{ name: 'a.txt', data: 'hello' }]),
    });
    expect(body.document).toMatchObject({
      kind: 'OTHER',
      previewStatus: 'NOT_APPLICABLE',
      mimeType: 'application/zip',
    });
    expect(
      (await s.h.admin(s.session, 'POST', `/admin/documents/${body.document.id}/publish`))
        .statusCode,
    ).toBe(200);
    expect(await s.h.drainPreviews()).toEqual([]);
  });
});

describe('unsafe files are rejected and leave nothing behind', () => {
  const leftovers = () => [...s.h.storage.objects.keys()];

  it('fake extension', async () => {
    const { status, body } = await s.h.upload(s.session, {
      fileName: 'invoice.pdf',
      content: await makePng(),
    });
    expect(status).toBe(422);
    expect(body.error.code).toBe('FILE_REJECTED');
    expect(leftovers()).toEqual([]);
    expect(await s.db.prisma.document.count()).toBe(0);
    expect(await s.db.prisma.upload.findFirst()).toMatchObject({ status: 'ABANDONED' });
  });

  it('zip bomb is refused at upload', async () => {
    const bomb = makeDocx([{ name: 'word/media/big.bin', data: Buffer.alloc(30 * 1024 * 1024) }]);
    expect((await s.h.upload(s.session, { fileName: 'bomb.docx', content: bomb })).status).toBe(
      422,
    );
    expect(leftovers()).toEqual([]);
  });

  it('a lying archive passes upload but fails its preview with a reason', async () => {
    const lying = makeDocx([
      { name: 'word/media/big.bin', data: Buffer.alloc(5_000_000), declaredSize: 100 },
    ]);
    const { status, body } = await s.h.upload(s.session, { fileName: 'lie.docx', content: lying });
    expect(status).toBe(200);
    expect(await s.h.drainPreviews()).toEqual(['failed']);
    expect(await doc(body.document.id)).toMatchObject({
      previewStatus: 'FAILED',
      previewError: expect.stringMatching(/directory|bomb|expands|damaged/i),
    });
    expect(s.h.conversions).toHaveLength(0);
  });

  it('huge image: refused by the preview step without decoding it', async () => {
    const { body } = await s.h.upload(s.session, {
      fileName: 'huge.png',
      content: makeHugePng(20_000, 20_000),
    });
    expect(await s.h.drainPreviews()).toEqual(['failed']);
    expect(await doc(body.document.id)).toMatchObject({
      previewStatus: 'FAILED',
      previewError: expect.stringMatching(/too large|megapixel/i),
    });
  });

  it('macros and external links stop conversion; a seller preview then lets it publish', async () => {
    const macro = await s.h.upload(s.session, {
      fileName: 'm.docm',
      content: makeDocx([{ name: 'word/vbaProject.bin', data: 'x' }]),
    });
    const link = await s.h.upload(s.session, {
      fileName: 'l.docx',
      content: makeDocx(
        [],
        '<Relationship Id="r" Type="http://x/oleObject" Target="file:///etc/passwd" TargetMode="External"/>',
      ),
    });
    expect(await s.h.drainPreviews()).toEqual(['failed', 'failed']);
    expect(s.h.conversions).toHaveLength(0);
    expect(await doc(macro.body.document.id)).toMatchObject({
      previewError: expect.stringMatching(/macro/i),
    });
    expect(await doc(link.body.document.id)).toMatchObject({
      previewError: expect.stringMatching(/links/i),
    });

    const publish = (id: string) => s.h.admin(s.session, 'POST', `/admin/documents/${id}/publish`);
    expect((await publish(macro.body.document.id)).statusCode).toBe(409);

    const own = await s.h.upload(s.session, {
      purpose: 'PREVIEW_SELLER',
      fileName: 'cover.png',
      content: await makePng(),
      documentId: macro.body.document.id,
    });
    expect(own.status).toBe(200);
    expect(own.body.document).toMatchObject({ previewStatus: 'READY', hasSellerPreview: true });
    expect((await publish(macro.body.document.id)).statusCode).toBe(200);
  });

  it('a broken PDF fails its preview, stays unpublished and says why', async () => {
    const { body } = await s.h.upload(s.session, {
      fileName: 'bad.pdf',
      content: Buffer.from('%PDF-1.4\nthis is not really a pdf'),
    });
    expect(await s.h.drainPreviews()).toEqual(['failed']);
    const failed = await doc(body.document.id);
    expect(failed).toMatchObject({ previewStatus: 'FAILED', status: 'DRAFT' });
    expect(failed.previewError).toMatch(/damaged|valid/i);
    expect(
      (await s.h.admin(s.session, 'POST', `/admin/documents/${failed.id}/publish`)).statusCode,
    ).toBe(409);
  });

  it('declared size that does not match what arrived', async () => {
    const content = makePdf(1);
    const { status } = await s.h.upload(s.session, {
      fileName: 'a.pdf',
      content,
      declaredSize: content.length - 10,
    });
    expect(status).toBe(422);
    expect(leftovers()).toEqual([]);
  });

  it('a failed copy leaves no document and no stored object', async () => {
    s.h.storage.failNextCopy();
    const { status } = await s.h.upload(s.session, { fileName: 'a.pdf', content: makePdf(1) });
    expect(status).toBe(500);
    expect(await s.db.prisma.document.count()).toBe(0);
    expect(leftovers()).toEqual([]);
  });

  it('a database failure after the copy removes the copied object too', async () => {
    await s.db.pg.exec(
      `ALTER TABLE documents ADD CONSTRAINT temporary_block CHECK (title <> 'blocked')`,
    );
    try {
      const { status } = await s.h.upload(s.session, {
        fileName: 'a.pdf',
        content: makePdf(1),
        details: { title: 'blocked' },
      });
      expect(status).toBe(500);
    } finally {
      await s.db.pg.exec('ALTER TABLE documents DROP CONSTRAINT temporary_block');
    }
    expect(await s.db.prisma.document.count()).toBe(0);
    expect(leftovers()).toEqual([]);
  });
});

describe('seller preview and sample are validated too', () => {
  let id: string;
  beforeEach(async () => {
    const { body } = await s.h.upload(s.session, { fileName: 'g.pdf', content: makePdf(2) });
    id = body.document.id as string;
  });

  const preview = (fileName: string, content: Buffer) =>
    s.h.upload(s.session, { purpose: 'PREVIEW_SELLER', fileName, content, documentId: id });

  it('must be an image, and is re-encoded to WebP so nothing hidden survives', async () => {
    expect((await preview('x.pdf', makePdf(1))).status).toBe(422);
    const hidden = Buffer.concat([await makePng(), Buffer.from('<script>alert(1)</script>')]);
    expect((await preview('x.png', hidden)).status).toBe(200);
    const file = await s.db.prisma.documentFile.findUniqueOrThrow({
      where: { documentId_role: { documentId: id, role: 'PREVIEW_SELLER' } },
    });
    const stored = s.h.storage.objects.get(file.storageKey) as Buffer;
    expect(isWebp(stored)).toBe(true);
    expect(stored.includes('<script>')).toBe(false);
    expect(file.storageKey).toMatch(/^previews\//);
  });

  it('a fake extension or an enormous pixel size is refused', async () => {
    expect((await preview('x.png', makePdf(1))).status).toBe(422);
    expect((await preview('x.png', makeHugePng(30_000, 30_000))).status).toBe(422);
  });

  it('replacing a preview deletes the old object', async () => {
    await preview('a.png', await makePng());
    const first = await s.db.prisma.documentFile.findUniqueOrThrow({
      where: { documentId_role: { documentId: id, role: 'PREVIEW_SELLER' } },
    });
    await preview('b.png', await makePng(300, 300));
    expect(s.h.storage.objects.has(first.storageKey)).toBe(false);
    expect(
      await s.db.prisma.documentFile.count({ where: { documentId: id, role: 'PREVIEW_SELLER' } }),
    ).toBe(1);
  });

  it('a sample is checked like any file and may not equal the original', async () => {
    const sample = (fileName: string, content: Buffer) =>
      s.h.upload(s.session, { purpose: 'SAMPLE', fileName, content, documentId: id });
    expect((await sample('copy.pdf', makePdf(2))).status).toBe(422);
    expect((await sample('excerpt.pdf', await makePng())).status).toBe(422);
    const ok = await sample('excerpt.pdf', makePdf(1));
    expect(ok.status).toBe(200);
    expect(ok.body.document.samplePath).toBe(`/admin/documents/${id}/sample`);
  });
});
