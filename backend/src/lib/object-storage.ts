import type { Readable } from 'node:stream';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface SignedUpload {
  url: string;
  /** Headers the browser must send exactly as given. */
  headers: Record<string, string>;
}

export interface DownloadOptions {
  expiresInSeconds: number;
  /** Sign as of this time instead of now, so the same URL comes back for a while. */
  signingDate?: Date;
  /** Makes the browser save the file instead of showing it. */
  attachmentName?: string;
}

/** The small part of object storage the app uses. Tests replace it with an in-memory fake. */
export interface ObjectStorage {
  presignUpload(
    key: string,
    options: { size: number; expiresInSeconds: number },
  ): Promise<SignedUpload>;
  presignDownload(key: string, options: DownloadOptions): Promise<string>;
  /** Size in bytes, or null when the object does not exist. */
  head(key: string): Promise<{ size: number } | null>;
  read(key: string): Promise<Readable>;
  /** Inclusive byte range. */
  readRange(key: string, start: number, end: number): Promise<Buffer>;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  copy(from: string, to: string): Promise<void>;
  /** Deleting an object that does not exist is not an error. */
  delete(key: string): Promise<void>;
}

const TEMP_CONTENT_TYPE = 'application/octet-stream';

function isNotFound(error: unknown): boolean {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e.name === 'NotFound' || e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404;
}

export function createObjectStorage(client: S3Client, bucket: string): ObjectStorage {
  return {
    async presignUpload(key, { size, expiresInSeconds }) {
      // Content-Length and Content-Type are signed: storage refuses any other size or type.
      const url = await getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          ContentLength: size,
          ContentType: TEMP_CONTENT_TYPE,
        }),
        {
          expiresIn: expiresInSeconds,
          signableHeaders: new Set(['content-length', 'content-type']),
        },
      );
      return { url, headers: { 'content-type': TEMP_CONTENT_TYPE } };
    },

    presignDownload(key, { expiresInSeconds, signingDate, attachmentName }) {
      return getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          ...(attachmentName
            ? {
                ResponseContentDisposition: contentDisposition(attachmentName),
                ResponseContentType: 'application/octet-stream',
              }
            : {}),
        }),
        { expiresIn: expiresInSeconds, ...(signingDate ? { signingDate } : {}) },
      );
    },

    async head(key) {
      try {
        const result = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return { size: result.ContentLength ?? 0 };
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },

    async read(key) {
      const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return result.Body as Readable;
    },

    async readRange(key, start, end) {
      const result = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key, Range: `bytes=${start}-${end}` }),
      );
      const body = result.Body as unknown as { transformToByteArray(): Promise<Uint8Array> };
      return Buffer.from(await body.transformToByteArray());
    },

    async put(key, body, contentType) {
      await client.send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }),
      );
    },

    async copy(from, to) {
      await client.send(
        new CopyObjectCommand({
          Bucket: bucket,
          Key: to,
          CopySource: `${bucket}/${from.split('/').map(encodeURIComponent).join('/')}`,
          ContentType: TEMP_CONTENT_TYPE,
          MetadataDirective: 'REPLACE',
        }),
      );
    },

    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

/** `attachment` with an ASCII fallback and the real name in RFC 5987 form. */
export function contentDisposition(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]|["\\;]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

const MARKER_KEY = '_docstore-environment';

/**
 * Stops a development server from running against the production bucket (or the reverse).
 * The first start writes a marker; later starts must match it.
 */
export async function assertBucketEnvironment(
  storage: ObjectStorage,
  environment: string,
): Promise<void> {
  if ((await storage.head(MARKER_KEY)) === null) {
    await storage.put(MARKER_KEY, Buffer.from(environment), 'text/plain');
    return;
  }
  const stream = await storage.read(MARKER_KEY);
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
  const found = Buffer.concat(chunks).toString('utf8').trim();
  if (found !== environment) {
    throw new Error(
      `The storage bucket belongs to the "${found}" environment but APP_ENVIRONMENT is "${environment}". ` +
        'Use a separate bucket for each environment.',
    );
  }
}
