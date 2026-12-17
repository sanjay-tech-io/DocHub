// Runs in a worker thread so a hostile file cannot block the API. Self-contained on purpose:
// it is also run directly from TypeScript in development and tests, where relative imports of
// other .ts files would not resolve.
import { parentPort, workerData } from 'node:worker_threads';
import { createCanvas } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import sharp from 'sharp';

interface Job {
  kind: 'pdf' | 'image';
  bytes: Uint8Array;
}
type Outcome =
  | { ok: true; pageCount: number; webp: Uint8Array; width: number; height: number }
  | { ok: false; permanent: boolean; reason: string };

const MAX_PIXELS = 80_000_000;
const PAGE_WIDTH = 900;
const MAX_HEIGHT = 2400;
const MAX_PDF_PAGES = 5000;

class Rejected extends Error {}

function watermark(width: number, height: number): Buffer {
  const size = Math.max(36, Math.round(width / 12));
  const step = size * 5;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
      `<defs><pattern id="p" width="${step}" height="${step}" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)">` +
      `<text x="0" y="${size}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${size}" font-weight="700" fill="#000" fill-opacity="0.16">PREVIEW</text>` +
      `</pattern></defs><rect width="100%" height="100%" fill="url(#p)"/></svg>`,
  );
}

function fade(width: number, height: number): Buffer {
  const start = Math.round(height * 0.7);
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
      `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">` +
      `<stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="0.95"/>` +
      `</linearGradient></defs><rect y="${start}" width="${width}" height="${height - start}" fill="url(#g)"/></svg>`,
  );
}

/** Compresses to WebP. `partial` crops to the top of the page and adds a watermark and fade. */
async function toWebp(image: Buffer, partial: boolean) {
  let pipeline = sharp(image, { limitInputPixels: MAX_PIXELS, failOn: 'error' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize({ width: PAGE_WIDTH, height: MAX_HEIGHT, fit: 'inside', withoutEnlargement: true });
  if (partial) {
    const resized = await pipeline.png().toBuffer({ resolveWithObject: true });
    const { width, height } = resized.info;
    const cropHeight = Math.max(1, Math.round(height * 0.55));
    const layers = [
      { input: watermark(width, cropHeight), top: 0, left: 0 },
      { input: fade(width, cropHeight), top: 0, left: 0 },
    ];
    pipeline = sharp(resized.data)
      .extract({ left: 0, top: 0, width, height: cropHeight })
      .composite(layers);
  }
  const out = await pipeline.webp({ quality: 68, effort: 4 }).toBuffer({ resolveWithObject: true });
  return { webp: out.data, width: out.info.width, height: out.info.height };
}

async function renderPdf(bytes: Uint8Array) {
  const loading = getDocument({
    data: bytes,
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: true,
    verbosity: 0,
  });
  let doc;
  try {
    doc = await loading.promise;
  } catch (error) {
    const name = (error as { name?: string }).name;
    if (name === 'PasswordException') throw new Rejected('The PDF is password-protected.');
    throw new Rejected('The PDF is damaged or not a valid PDF.');
  }
  try {
    if (doc.numPages > MAX_PDF_PAGES) throw new Rejected('The PDF has too many pages.');
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    if (!(base.width > 0 && base.height > 0)) throw new Rejected('The PDF page has no size.');
    const scale = Math.min(PAGE_WIDTH / base.width, MAX_HEIGHT / base.height, 3);
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas(
      Math.max(1, Math.ceil(viewport.width)),
      Math.max(1, Math.ceil(viewport.height)),
    );
    await page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport }).promise;
    const result = await toWebp(canvas.toBuffer('image/png'), doc.numPages === 1);
    return { pageCount: doc.numPages, ...result };
  } finally {
    await loading.destroy();
  }
}

async function renderImage(bytes: Uint8Array) {
  const buffer = Buffer.from(bytes);
  let meta;
  try {
    meta = await sharp(buffer, { limitInputPixels: MAX_PIXELS }).metadata();
  } catch (error) {
    if (/pixel limit/i.test((error as Error).message)) {
      throw new Rejected('The image is too large (over 80 megapixels).');
    }
    throw new Rejected('The image is damaged or not a valid image.');
  }
  if (!meta.width || !meta.height || meta.width * meta.height > MAX_PIXELS) {
    throw new Rejected('The image is too large (over 80 megapixels).');
  }
  try {
    // An image is always one page, so it always gets the partial, watermarked treatment.
    return { pageCount: 1, ...(await toWebp(buffer, true)) };
  } catch (error) {
    if (/pixel limit/i.test((error as Error).message)) {
      throw new Rejected('The image is too large (over 80 megapixels).');
    }
    throw new Rejected('The image is damaged or not a valid image.');
  }
}

async function run(job: Job): Promise<Outcome> {
  try {
    const done = job.kind === 'pdf' ? await renderPdf(job.bytes) : await renderImage(job.bytes);
    return { ok: true, ...done };
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, permanent: true, reason: error.message };
    return { ok: false, permanent: false, reason: 'The preview could not be rendered.' };
  }
}

if (parentPort) {
  const outcome = await run(workerData as Job);
  parentPort.postMessage(outcome);
}
