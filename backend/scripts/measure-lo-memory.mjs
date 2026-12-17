/**
 * Measures the peak memory LibreOffice needs to convert large Office files to PDF.
 * Linux only (reads /proc), so run it inside the Docker image:
 *
 *   docker run --rm --memory=2g docstore-backend node backend/scripts/measure-lo-memory.mjs
 *
 * To measure your own files (the most realistic test), mount them and pass the paths:
 *
 *   docker run --rm --memory=2g -v "${PWD}/samples:/samples:ro" docstore-backend \
 *     node backend/scripts/measure-lo-memory.mjs /samples/big.docx /samples/big.xlsx
 *
 * With --generate <dir> it only writes the synthetic source files.
 */
import { spawn } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';

const TIMEOUT_MS = 10 * 60_000;

// --- synthetic documents -----------------------------------------------------

/** An uncompressible noise PNG, so images cost what real photos would. */
function noisePng(size, seed) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const rows = Buffer.alloc(size * (size * 3 + 1));
  let state = seed + 1;
  for (let i = 0; i < rows.length; i += 1) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    rows[i] = i % (size * 3 + 1) === 0 ? 0 : state >>> 24;
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}

const NAMESPACES = [
  ['office', 'office'],
  ['text', 'text'],
  ['table', 'table'],
  ['draw', 'drawing'],
  ['presentation', 'presentation'],
  ['style', 'style'],
]
  .map(([prefix, name]) => `xmlns:${prefix}="urn:oasis:names:tc:opendocument:xmlns:${name}:1.0"`)
  .concat(
    'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"',
    'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"',
  )
  .join(' ');

const flatDocument = (mimeType, body) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<office:document ${NAMESPACES} office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.${mimeType}">
<office:body>${body}</office:body>
</office:document>`;

const image = (png, width) =>
  `<draw:frame svg:width="${width}cm" svg:height="${width}cm" svg:x="2cm" svg:y="3cm"><draw:image><office:binary-data>${png}</office:binary-data></draw:image></draw:frame>`;

const sentence = 'The quick brown fox jumps over the lazy dog and keeps on running. ';

/** Hundreds of pages of text with 30 images. */
function writerDocument() {
  let body = '';
  for (let i = 0; i < 5000; i += 1) {
    body += `<text:p>${i} ${sentence.repeat(6)}</text:p>`;
    if (i % 170 === 0) body += `<text:p>${image(noisePng(500, i), 10)}</text:p>`;
  }
  return flatDocument('text', `<office:text>${body}</office:text>`);
}

/** Five sheets of 5,000 rows by 12 columns, with formulas. */
function calcDocument() {
  let sheets = '';
  for (let sheet = 1; sheet <= 5; sheet += 1) {
    let rows = '';
    for (let row = 1; row <= 5_000; row += 1) {
      let cells = '';
      for (let column = 1; column <= 11; column += 1) {
        const value = row * column;
        cells += `<table:table-cell office:value-type="float" office:value="${value}"><text:p>${value}</text:p></table:table-cell>`;
      }
      cells += `<table:table-cell table:formula="of:=SUM([.A${row}:.K${row}])"/>`;
      rows += `<table:table-row>${cells}</table:table-row>`;
    }
    sheets += `<table:table table:name="Sheet${sheet}">${rows}</table:table>`;
  }
  return flatDocument('spreadsheet', `<office:spreadsheet>${sheets}</office:spreadsheet>`);
}

/** 100 slides, each with text and an image. */
function impressDocument() {
  let pages = '';
  for (let i = 0; i < 100; i += 1) {
    pages += `<draw:page draw:name="Slide ${i + 1}"><draw:frame svg:width="24cm" svg:height="2cm" svg:x="2cm" svg:y="1cm"><draw:text-box><text:p>Slide ${i + 1}. ${sentence}</text:p></draw:text-box></draw:frame>${image(noisePng(400, i), 12)}</draw:page>`;
  }
  return flatDocument('presentation', `<office:presentation>${pages}</office:presentation>`);
}

const SYNTHETIC = [
  { file: 'large.fodt', make: writerDocument, office: 'docx:MS Word 2007 XML' },
  { file: 'large.fods', make: calcDocument, office: 'xlsx:Calc MS Excel 2007 XML' },
  { file: 'large.fodp', make: impressDocument, office: 'pptx:Impress MS PowerPoint 2007 XML' },
];

// --- measuring ---------------------------------------------------------------

/** Resident memory of all LibreOffice processes, in KiB. */
async function officeMemoryKib() {
  let total = 0;
  for (const pid of await readdir('/proc')) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const status = await readFile(`/proc/${pid}/status`, 'utf8');
      if (!/^Name:\s+(soffice|oosplash)/m.test(status)) continue;
      total += Number(/^VmRSS:\s+(\d+)/m.exec(status)?.[1] ?? 0);
    } catch {
      // The process exited while we were reading it.
    }
  }
  return total;
}

async function convert(input, format, outDir) {
  const profile = await mkdtemp(join(tmpdir(), 'lo-profile-'));
  const started = Date.now();
  let peakKib = 0;
  const child = spawn(
    'soffice',
    [
      `-env:UserInstallation=file://${profile}`,
      '--headless',
      '--norestore',
      '--convert-to',
      format,
      '--outdir',
      outDir,
      input,
    ],
    { stdio: 'ignore', detached: true },
  );
  const sampler = setInterval(() => {
    void officeMemoryKib().then((kib) => {
      peakKib = Math.max(peakKib, kib);
    });
  }, 50);
  const timeout = setTimeout(() => process.kill(-child.pid, 'SIGKILL'), TIMEOUT_MS);
  const code = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', resolve);
  });
  clearInterval(sampler);
  clearTimeout(timeout);
  await rm(profile, { recursive: true, force: true });

  const output = join(outDir, `${basename(input, extname(input))}.${format.split(':')[0]}`);
  const produced = await stat(output).catch(() => undefined);
  return {
    output,
    ok: code === 0 && produced !== undefined,
    peakMib: Math.round(peakKib / 1024),
    seconds: Math.round((Date.now() - started) / 1000),
  };
}

const sizeMib = async (path) => ((await stat(path)).size / 1024 / 1024).toFixed(1);

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--generate') {
    await mkdir(args[1], { recursive: true });
    for (const { file, make } of SYNTHETIC) await writeFile(join(args[1], file), make());
    return;
  }
  if (process.platform !== 'linux') throw new Error('Run this inside the Docker image.');

  const work = await mkdtemp(join(tmpdir(), 'lo-measure-'));
  const inputs = [...args];
  if (inputs.length === 0) {
    for (const { file, make, office } of SYNTHETIC) {
      const source = join(work, file);
      await writeFile(source, make());
      const made = await convert(source, office, work);
      if (!made.ok) throw new Error(`could not create the Office file from ${file}`);
      inputs.push(made.output);
    }
  }

  const results = [];
  for (const input of inputs) {
    const result = await convert(input, 'pdf', join(work, 'pdf'));
    results.push({
      file: basename(input),
      'input MiB': await sizeMib(input),
      'peak memory MiB': result.peakMib,
      seconds: result.seconds,
      converted: result.ok,
    });
  }
  console.table(results);
  console.log('Add about 150 MiB for the Node server running alongside LibreOffice.');
  await rm(work, { recursive: true, force: true });
}

await main();
