import type { DocumentKind } from '../../generated/prisma/enums.js';
import {
  checkZipDirectory,
  readZipDirectory,
  ZipError,
  type RangeReader,
  type ZipEntry,
} from '../../lib/zip.js';

export type Family =
  | 'pdf'
  | 'png'
  | 'jpeg'
  | 'webp'
  | 'gif'
  | 'ooxml-word'
  | 'ooxml-excel'
  | 'ooxml-powerpoint'
  | 'odf'
  | 'legacy-office'
  | 'text'
  | 'zip'
  | 'other';

export interface DetectedFile {
  ok: true;
  kind: DocumentKind;
  family: Family;
  /** The type the file really is. Never taken from the browser. */
  mime: string;
  extension: string;
  /** The zip directory, for Office and OpenDocument files. */
  entries: ZipEntry[] | undefined;
}
export type Verdict = DetectedFile | { ok: false; reason: string };

/** Extensions that promise a specific content. A file that does not match is rejected. */
const EXTENSION_FAMILY: Record<string, Family> = {
  pdf: 'pdf',
  png: 'png',
  jpg: 'jpeg',
  jpeg: 'jpeg',
  webp: 'webp',
  gif: 'gif',
  docx: 'ooxml-word',
  docm: 'ooxml-word',
  dotx: 'ooxml-word',
  dotm: 'ooxml-word',
  xlsx: 'ooxml-excel',
  xlsm: 'ooxml-excel',
  xltx: 'ooxml-excel',
  xltm: 'ooxml-excel',
  pptx: 'ooxml-powerpoint',
  pptm: 'ooxml-powerpoint',
  potx: 'ooxml-powerpoint',
  potm: 'ooxml-powerpoint',
  odt: 'odf',
  ods: 'odf',
  odp: 'odf',
  odg: 'odf',
  ott: 'odf',
  ots: 'odf',
  otp: 'odf',
  otg: 'odf',
  doc: 'legacy-office',
  xls: 'legacy-office',
  ppt: 'legacy-office',
  txt: 'text',
  csv: 'text',
  zip: 'zip',
};

const ODF_MIME_EXTENSIONS: Record<string, string[]> = {
  'application/vnd.oasis.opendocument.text': ['odt'],
  'application/vnd.oasis.opendocument.text-template': ['ott'],
  'application/vnd.oasis.opendocument.spreadsheet': ['ods'],
  'application/vnd.oasis.opendocument.spreadsheet-template': ['ots'],
  'application/vnd.oasis.opendocument.presentation': ['odp'],
  'application/vnd.oasis.opendocument.presentation-template': ['otp'],
  'application/vnd.oasis.opendocument.graphics': ['odg'],
  'application/vnd.oasis.opendocument.graphics-template': ['otg'],
};

const OOXML_MIME: Partial<Record<Family, string>> = {
  'ooxml-word': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'ooxml-excel': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'ooxml-powerpoint': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const MIME_BY_FAMILY: Partial<Record<Family, string>> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  'legacy-office': 'application/octet-stream',
  text: 'text/plain',
  zip: 'application/zip',
};

/** Content that a file claiming to be something else must not turn out to be. */
const STRICT_FAMILIES = new Set<Family>([
  'pdf',
  'png',
  'jpeg',
  'webp',
  'gif',
  'ooxml-word',
  'ooxml-excel',
  'ooxml-powerpoint',
  'odf',
]);

export const OOXML_LIMITS = { maxEntries: 10_000, maxTotalBytes: 500 * 1024 * 1024, maxRatio: 200 };

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot < 0 ? '' : fileName.slice(dot + 1).toLowerCase();
}

function startsWith(buffer: Buffer, bytes: number[], offset = 0): boolean {
  return bytes.every((byte, i) => buffer[offset + i] === byte);
}

function looksLikeText(sample: Buffer): boolean {
  if (sample.length === 0) return false;
  if (sample.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(sample);
    return true;
  } catch {
    // A multi-byte character cut off at the end of the sample is fine.
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(sample.subarray(0, sample.length - 3));
      return true;
    } catch {
      return false;
    }
  }
}

async function zipFamily(
  reader: RangeReader,
  head: Buffer,
): Promise<{ family: Family; entries: ZipEntry[] | undefined; odfMime?: string }> {
  let entries: ZipEntry[];
  try {
    entries = await readZipDirectory(reader);
  } catch (error) {
    if (error instanceof ZipError) return { family: 'zip', entries: undefined };
    throw error;
  }
  const names = new Set(entries.map((entry) => entry.name));
  // ODF: a stored "mimetype" entry comes first, so its text is in the first bytes.
  const text = head.subarray(30, 200).toString('latin1');
  const odfMime = Object.keys(ODF_MIME_EXTENSIONS).find((mime) => text.includes(mime));
  if (odfMime && head.toString('latin1', 30, 38) === 'mimetype') {
    return { family: 'odf', entries, odfMime };
  }
  if (names.has('[Content_Types].xml')) {
    if (names.has('word/document.xml')) return { family: 'ooxml-word', entries };
    if (names.has('xl/workbook.xml')) return { family: 'ooxml-excel', entries };
    if (names.has('ppt/presentation.xml')) return { family: 'ooxml-powerpoint', entries };
  }
  return { family: 'zip', entries };
}

/**
 * Works out what a file really is from its bytes and decides whether its name may stay.
 * `head` is the first part of the file (up to 64 KB); `reader` gives ranged access.
 */
export async function detectFile(input: {
  fileName: string;
  head: Buffer;
  reader: RangeReader;
}): Promise<Verdict> {
  const { fileName, head, reader } = input;
  const extension = extensionOf(fileName);
  const claimed = EXTENSION_FAMILY[extension];
  let odfMime: string | undefined;
  let entries: ZipEntry[] | undefined;
  let detected: Family;

  if (head.subarray(0, 1024).includes('%PDF-')) detected = 'pdf';
  else if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) detected = 'png';
  else if (startsWith(head, [0xff, 0xd8, 0xff])) detected = 'jpeg';
  else if (startsWith(head, [0x47, 0x49, 0x46, 0x38])) detected = 'gif';
  else if (
    startsWith(head, [0x52, 0x49, 0x46, 0x46]) &&
    head.toString('latin1', 8, 12) === 'WEBP'
  ) {
    detected = 'webp';
  } else if (startsWith(head, [0x50, 0x4b, 0x03, 0x04])) {
    const zip = await zipFamily(reader, head);
    detected = zip.family;
    entries = zip.entries;
    odfMime = zip.odfMime;
  } else if (startsWith(head, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    detected = 'legacy-office';
  } else if (claimed === 'text' && looksLikeText(head)) detected = 'text';
  else detected = 'other';

  const name = `.${extension || '(none)'}`;
  if (claimed) {
    const matches =
      detected === claimed ||
      // A plain text file may legitimately be empty of structure; nothing else is allowed.
      (claimed === 'text' && detected === 'text');
    if (!matches) {
      const encrypted = detected === 'legacy-office' && claimed.startsWith('ooxml');
      return {
        ok: false,
        reason: encrypted
          ? `The file is named ${name} but is not a valid document. It may be password-protected.`
          : `The file is named ${name} but its content is not that type.`,
      };
    }
    if (detected === 'odf' && !ODF_MIME_EXTENSIONS[odfMime ?? '']?.includes(extension)) {
      return {
        ok: false,
        reason: `The file is named ${name} but is a different OpenDocument type.`,
      };
    }
  } else if (STRICT_FAMILIES.has(detected)) {
    return {
      ok: false,
      reason: `The file's content is a ${detected.replace('ooxml-', '')} document but it is named ${name}. Rename it with the correct extension.`,
    };
  }

  if (
    entries &&
    (detected === 'ooxml-word' ||
      detected === 'ooxml-excel' ||
      detected === 'ooxml-powerpoint' ||
      detected === 'odf')
  ) {
    const problem = checkZipDirectory(entries, reader.size, OOXML_LIMITS);
    if (problem) return { ok: false, reason: problem };
  }

  const officeLike =
    detected === 'ooxml-word' ||
    detected === 'ooxml-excel' ||
    detected === 'ooxml-powerpoint' ||
    detected === 'odf' ||
    detected === 'text' ||
    (detected === 'legacy-office' && ['doc', 'xls', 'ppt'].includes(extension));
  let kind: DocumentKind = 'OTHER';
  if (detected === 'pdf') kind = 'PDF';
  else if (['png', 'jpeg', 'webp', 'gif'].includes(detected)) kind = 'IMAGE';
  else if (officeLike) kind = 'OFFICE';

  const mime =
    OOXML_MIME[detected] ?? odfMime ?? MIME_BY_FAMILY[detected] ?? 'application/octet-stream';
  return {
    ok: true,
    kind,
    family: detected,
    mime: detected === 'text' && extension === 'csv' ? 'text/csv' : mime,
    extension,
    entries,
  };
}
