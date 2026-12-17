import {
  checkZipDirectory,
  readZipDirectory,
  readZipEntry,
  ZipError,
  bufferReader,
} from '../../lib/zip.js';
import { OOXML_LIMITS, type Family } from './detect.js';

export type Inspection = { ok: true } | { ok: false; reason: string };

// The scan runs on the server's main thread, so it is kept small. Bigger documents need their own preview.
const MAX_XML_BYTES = 16 * 1024 * 1024;
const EXTERNAL_SCHEME = /^\s*(?:https?|ftp|file|smb|\\\\|\/\/)/i;

/**
 * Looks inside an Office or OpenDocument file before LibreOffice opens it, and refuses files
 * that unpack to far more than they declare, carry macros, or reach out to other places.
 * Plain hyperlinks are fine: they do nothing until someone clicks them.
 * Never puts a link's address in the reason.
 */
export async function inspectOfficeFile(archive: Buffer, family: Family): Promise<Inspection> {
  if (
    family !== 'ooxml-word' &&
    family !== 'ooxml-excel' &&
    family !== 'ooxml-powerpoint' &&
    family !== 'odf'
  ) {
    return { ok: true };
  }

  try {
    const entries = await readZipDirectory(bufferReader(archive));
    const problem = checkZipDirectory(entries, archive.length, OOXML_LIMITS);
    if (problem) return { ok: false, reason: problem };

    // The directory can lie about sizes, so unpack every part with its declared size as the cap.
    let total = 0;
    const xml = new Map<string, string>();
    for (const entry of entries) {
      if (entry.name.endsWith('/')) continue;
      const wanted =
        entry.name.endsWith('.rels') || entry.name === 'content.xml' || entry.name === 'styles.xml';
      const data = await readZipEntry(
        archive,
        entry,
        wanted ? Math.min(MAX_XML_BYTES, entry.uncompressedSize) : entry.uncompressedSize,
      );
      if (data.length !== entry.uncompressedSize) {
        return { ok: false, reason: 'The file does not match its own directory.' };
      }
      total += data.length;
      if (total > OOXML_LIMITS.maxTotalBytes) {
        return { ok: false, reason: 'The file is too large once unpacked.' };
      }
      if (wanted) xml.set(entry.name, data.toString('utf8'));
    }

    for (const entry of entries) {
      if (/(^|\/)vbaProject\.bin$/i.test(entry.name) || /^(Basic|Scripts)\//.test(entry.name)) {
        return {
          ok: false,
          reason:
            'The file contains macros, so no automatic preview is made. Upload your own preview.',
        };
      }
      if (entry.name.startsWith('xl/externalLinks/')) {
        return externalLinks();
      }
    }

    for (const [name, text] of xml) {
      if (name.endsWith('.rels')) {
        for (const tag of text.match(/<Relationship\b[^>]*>/g) ?? []) {
          if (!/TargetMode\s*=\s*"External"/i.test(tag)) continue;
          const type = /Type\s*=\s*"([^"]*)"/i.exec(tag)?.[1] ?? '';
          if (!type.endsWith('/hyperlink')) return externalLinks();
        }
      } else {
        if (/dde-(?:connection|source|link)|office:dde/i.test(text)) return externalLinks();
        for (const tag of text.match(/<[A-Za-z][\w:.-]*\s[^>]*xlink:href\s*=\s*"[^"]*"[^>]*>/g) ??
          []) {
          const element = /^<([\w:.-]+)/.exec(tag)?.[1] ?? '';
          const target = /xlink:href\s*=\s*"([^"]*)"/.exec(tag)?.[1] ?? '';
          if (element !== 'text:a' && element !== 'draw:a' && EXTERNAL_SCHEME.test(target)) {
            return externalLinks();
          }
        }
      }
    }
    return { ok: true };
  } catch (error) {
    if (error instanceof ZipError) return { ok: false, reason: error.message };
    throw error;
  }
}

function externalLinks(): Inspection {
  return {
    ok: false,
    reason:
      'The file links to content outside itself (linked images, objects or data). No automatic preview is made. Embed the content or upload your own preview.',
  };
}
