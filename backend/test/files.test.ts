import { describe, expect, it } from 'vitest';
import { bufferReader } from '../src/lib/zip.js';
import { detectFile } from '../src/modules/files/detect.js';
import { inspectOfficeFile } from '../src/modules/files/safety.js';
import { makeDocx, makeJpeg, makeOdt, makePdf, makePng, makeZip } from './helpers/fixtures.js';

async function detect(fileName: string, content: Buffer) {
  return detectFile({ fileName, head: content.subarray(0, 65_536), reader: bufferReader(content) });
}

describe('file type detection', () => {
  it('recognises each supported type from its content', async () => {
    const cases: [string, Buffer, string, string][] = [
      ['a.pdf', makePdf(2), 'PDF', 'application/pdf'],
      ['a.png', await makePng(), 'IMAGE', 'image/png'],
      ['a.jpg', await makeJpeg(), 'IMAGE', 'image/jpeg'],
      [
        'a.docx',
        makeDocx(),
        'OFFICE',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ],
      ['a.odt', makeOdt(), 'OFFICE', 'application/vnd.oasis.opendocument.text'],
      ['a.txt', Buffer.from('hello world\n'), 'OFFICE', 'text/plain'],
      ['a.csv', Buffer.from('a,b\n1,2\n'), 'OFFICE', 'text/csv'],
      ['a.zip', makeZip([{ name: 'x.bin', data: 'x' }]), 'OTHER', 'application/zip'],
      [
        'song.mp3',
        Buffer.from('ID3\u0003\u0000\u0000\u0000\u0000\u0000\u0000data'),
        'OTHER',
        'application/octet-stream',
      ],
    ];
    for (const [name, content, kind, mime] of cases) {
      const verdict = await detect(name, content);
      expect(verdict.ok, name).toBe(true);
      if (verdict.ok) {
        expect(verdict.kind, name).toBe(kind);
        expect(verdict.mime, name).toBe(mime);
      }
    }
  });

  it('rejects a fake extension in either direction', async () => {
    const png = await makePng();
    for (const [name, content] of [
      ['report.pdf', png],
      ['photo.png', makePdf(1)],
      ['report.docx', makePdf(1)],
      ['notes.txt', png],
      ['archive.zip', makePdf(1)],
      ['report.docx', makeZip([{ name: 'a', data: 'b' }])],
      [
        'sheet.odt',
        makeZip([
          {
            name: 'mimetype',
            data: 'application/vnd.oasis.opendocument.spreadsheet',
            stored: true,
          },
        ]),
      ],
      // Content that is a document but has an unrelated name.
      ['movie.mp4', makePdf(1)],
      ['noextension', png],
    ] as const) {
      const verdict = await detect(name, content);
      expect(verdict.ok, name).toBe(false);
    }
  });

  it('explains a password-protected Office file', async () => {
    const cfb = Buffer.concat([
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      Buffer.alloc(600),
    ]);
    const verdict = await detect('secret.docx', cfb);
    expect(verdict).toMatchObject({ ok: false });
    expect(verdict.ok === false && verdict.reason).toMatch(/password/i);
  });

  it('accepts old Office formats only under their own extensions', async () => {
    const cfb = Buffer.concat([
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      Buffer.alloc(600),
    ]);
    expect(await detect('old.doc', cfb)).toMatchObject({ ok: true, kind: 'OFFICE' });
    expect(await detect('installer.msi', cfb)).toMatchObject({ ok: true, kind: 'OTHER' });
  });

  it('rejects a zip that unpacks to far more than it should', async () => {
    const bomb = makeDocx([{ name: 'word/media/big.bin', data: Buffer.alloc(30 * 1024 * 1024) }]);
    expect(bomb.length).toBeLessThan(200_000);
    const verdict = await detect('bomb.docx', bomb);
    expect(verdict).toMatchObject({ ok: false });
    expect(verdict.ok === false && verdict.reason).toMatch(/zip bomb|expands/i);
  });

  it('rejects an archive with a path that escapes its folder', async () => {
    const evil = makeDocx([{ name: '../../etc/passwd', data: 'x' }]);
    expect(await detect('a.docx', evil)).toMatchObject({ ok: false });
  });
});

describe('Office file inspection', () => {
  it('passes a plain document and a document with only hyperlinks', async () => {
    expect(await inspectOfficeFile(makeDocx(), 'ooxml-word')).toEqual({ ok: true });
    const link =
      '<Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com" TargetMode="External"/>';
    expect(await inspectOfficeFile(makeDocx([], link), 'ooxml-word')).toEqual({ ok: true });
  });

  it('refuses links to outside content without repeating the address', async () => {
    const image =
      '<Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="http://169.254.169.254/latest" TargetMode="External"/>';
    const result = await inspectOfficeFile(makeDocx([], image), 'ooxml-word');
    expect(result).toMatchObject({ ok: false });
    expect(JSON.stringify(result)).not.toContain('169.254');
    expect(
      await inspectOfficeFile(
        makeDocx([{ name: 'xl/externalLinks/externalLink1.xml', data: '<x/>' }]),
        'ooxml-word',
      ),
    ).toMatchObject({ ok: false });
  });

  it('refuses macros in Office and OpenDocument files', async () => {
    const withMacro = makeDocx([{ name: 'word/vbaProject.bin', data: 'binary' }]);
    expect(await inspectOfficeFile(withMacro, 'ooxml-word')).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/macro/i),
    });
    const odf = makeOdt('<x/>', [{ name: 'Basic/Standard/Module1.xml', data: '<x/>' }]);
    expect(await inspectOfficeFile(odf, 'odf')).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/macro/i),
    });
  });

  it('refuses OpenDocument links to outside content but allows hyperlinks', async () => {
    const linked = makeOdt('<draw:image xlink:href="http://example.com/a.png"/>');
    expect(await inspectOfficeFile(linked, 'odf')).toMatchObject({ ok: false });
    const dde = makeOdt('<text:dde-connection-decl/>');
    expect(await inspectOfficeFile(dde, 'odf')).toMatchObject({ ok: false });
    const hyperlink = makeOdt(
      '<text:a xlink:href="http://example.com">x</text:a><draw:image xlink:href="Pictures/a.png"/>',
    );
    expect(await inspectOfficeFile(hyperlink, 'odf')).toEqual({ ok: true });
  });

  it('catches an archive whose directory lies about sizes', async () => {
    const lying = makeDocx([
      { name: 'word/media/big.bin', data: Buffer.alloc(5_000_000), declaredSize: 100 },
    ]);
    expect(await inspectOfficeFile(lying, 'ooxml-word')).toMatchObject({ ok: false });
  });

  it('does nothing for types that are not archives', async () => {
    expect(await inspectOfficeFile(Buffer.from('plain'), 'text')).toEqual({ ok: true });
  });
});
