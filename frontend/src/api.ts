// Types only: importing a value from @docstore/shared would pull zod into the browser bundle.
import type {
  AdminDocument,
  AdminDocumentList,
  CompleteUpload,
  DocumentList,
  HealthResponse,
  PublicDocument,
  PublicDocumentSummary,
  RequestUpload,
} from '@docstore/shared';
import { apiFetch } from './wake.js';

const configured = import.meta.env['VITE_API_URL'] as string | undefined;

/**
 * Where public calls go. A production build uses this site's own `/api`, which Vercel forwards to
 * the API (vercel.json). VITE_API_URL overrides it, and development talks to the local backend.
 */
export const API_URL = configured || (import.meta.env.PROD ? '/api' : 'http://localhost:3000');
/**
 * Admin calls go through this site's own address (`/api`, proxied to the API by Vercel or by
 * Vite), so the session cookie is first-party and survives blocked third-party cookies.
 */
export const ADMIN_BASE = '/api/admin';
/** Same as the server's limit; the server checks again. */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * True when the server could not be reached or gave no usable answer (network failure, timeout,
 * a proxy page instead of JSON, a 5xx), as opposed to answering "no".
 */
export const isUnreachable = (error: unknown): boolean =>
  !(error instanceof ApiError) || error.status === 0 || error.status >= 500;

// --- Checking what the server sent -------------------------------------------------------

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null;
const isString = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number => typeof value === 'number';
const orNull = (check: (value: unknown) => boolean) => (value: unknown) =>
  value === null || check(value);

function shape(value: unknown, checks: Record<string, (value: unknown) => boolean>): boolean {
  return isObject(value) && Object.entries(checks).every(([key, check]) => check(value[key]));
}

const summaryChecks = {
  id: isString,
  title: isString,
  description: isString,
  kind: isString,
  pricePaise: isNumber,
  pageCount: orNull(isNumber),
  previewPath: orNull(isString),
};
const detailChecks = {
  ...summaryChecks,
  fileName: isString,
  mimeType: isString,
  sizeBytes: isNumber,
  samplePath: orNull(isString),
};
const adminChecks = {
  ...detailChecks,
  status: isString,
  previewStatus: isString,
  previewError: orNull(isString),
  hasSellerPreview: (value: unknown) => typeof value === 'boolean',
};

// The caller names the type the checks above prove; one cast lives here instead of at every call.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
function expect<T>(value: unknown, ok: boolean, what: string): T {
  if (!ok) throw new ApiError(502, 'BAD_RESPONSE', `The server sent an unexpected ${what}.`);
  return value as T;
}

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
function list<T>(value: unknown, checks: Record<string, (v: unknown) => boolean>, what: string): T {
  const ok =
    isObject(value) &&
    Array.isArray(value['items']) &&
    value['items'].every((item) => shape(item, checks)) &&
    orNull(isString)(value['nextCursor']);
  return expect<T>(value, ok, what);
}

export async function failure(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  const error = isObject(body) && isObject(body['error']) ? body['error'] : null;
  if (error && isString(error['code']) && isString(error['message'])) {
    return new ApiError(response.status, error['code'], error['message']);
  }
  return new ApiError(response.status, 'UNKNOWN', `The request failed (${response.status}).`);
}

export function timeout(signal?: AbortSignal | null): AbortSignal {
  const limit = AbortSignal.timeout(15_000);
  return signal ? AbortSignal.any([signal, limit]) : limit;
}

// --- Public ------------------------------------------------------------------------------

export async function fetchHealth(signal: AbortSignal): Promise<HealthResponse> {
  const response = await apiFetch(`${API_URL}/health`, { signal: timeout(signal) });
  if (!response.ok) throw new Error(`health check returned ${response.status}`);
  const body: unknown = await response.json();
  return expect<HealthResponse>(body, isObject(body) && body['status'] === 'ok', 'answer');
}

export async function fetchDocuments(signal: AbortSignal, cursor?: string): Promise<DocumentList> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  const response = await apiFetch(`${API_URL}/documents${query}`, { signal: timeout(signal) });
  if (!response.ok) throw await failure(response);
  return list<DocumentList>(await response.json(), summaryChecks, 'document list');
}

export async function fetchDocument(id: string, signal: AbortSignal): Promise<PublicDocument> {
  const response = await apiFetch(`${API_URL}/documents/${id}`, { signal: timeout(signal) });
  if (!response.ok) throw await failure(response);
  const body: unknown = await response.json();
  return expect<PublicDocument>(body, shape(body, detailChecks), 'document');
}

export type { PublicDocumentSummary };

// --- Admin -------------------------------------------------------------------------------

let csrfToken = '';

async function admin(path: string, init: RequestInit = {}): Promise<Response> {
  const method = init.method ?? 'GET';
  const headers = new Headers(init.headers);
  if (method !== 'GET') {
    headers.set('x-csrf-token', csrfToken);
    if (init.body) headers.set('content-type', 'application/json');
  }
  const response = await apiFetch(`${ADMIN_BASE}${path}`, {
    ...init,
    headers,
    credentials: 'same-origin',
    signal: timeout(init.signal),
  });
  if (!response.ok) throw await failure(response);
  return response;
}

/** Seller call that returns parsed JSON, or undefined for an empty answer (204). */
export async function adminJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await admin(path, init);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

async function readCsrf(response: Response): Promise<void> {
  const body: unknown = await response.json();
  csrfToken = expect<{ csrfToken: string }>(
    body,
    shape(body, { csrfToken: isString }),
    'session',
  ).csrfToken;
}

export async function adminLogin(password: string): Promise<void> {
  await readCsrf(await admin('/login', { method: 'POST', body: JSON.stringify({ password }) }));
}

/** Resolves if a session exists (and learns its CSRF token); rejects with 401 otherwise. */
export async function adminSession(): Promise<void> {
  await readCsrf(await admin('/session'));
}

export async function adminLogout(): Promise<void> {
  await admin('/logout', { method: 'POST' });
  csrfToken = '';
}

export async function adminDocuments(): Promise<AdminDocumentList> {
  const response = await admin('/documents?limit=60');
  return list<AdminDocumentList>(await response.json(), adminChecks, 'document list');
}

export async function adminAction(
  id: string,
  action: 'publish' | 'archive' | 'retry-preview',
): Promise<AdminDocument> {
  const body: unknown = await (
    await admin(`/documents/${id}/${action}`, { method: 'POST' })
  ).json();
  return expect<AdminDocument>(body, shape(body, adminChecks), 'document');
}

/**
 * Sends a file straight to storage with a short-lived signed URL, then asks the API to check
 * and accept it. The file never passes through the API.
 */
export async function uploadFile(
  request: RequestUpload,
  file: File,
  details: CompleteUpload,
  onProgress: (percent: number) => void,
): Promise<AdminDocument> {
  const asked: unknown = await (
    await admin('/uploads', { method: 'POST', body: JSON.stringify(request) })
  ).json();
  const signed = expect<{ uploadId: string; url: string; headers: Record<string, string> }>(
    asked,
    shape(asked, { uploadId: isString, url: isString, headers: isObject }),
    'upload ticket',
  );
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', signed.url);
    for (const [name, value] of Object.entries(signed.headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else
        reject(new ApiError(xhr.status, 'UPLOAD_FAILED', 'The file could not be sent to storage.'));
    };
    xhr.onerror = () => {
      reject(
        new ApiError(
          0,
          'UPLOAD_FAILED',
          'The file could not be sent to storage. Check your connection.',
        ),
      );
    };
    xhr.send(file);
  });
  const done: unknown = await (
    await admin(`/uploads/${signed.uploadId}/complete`, {
      method: 'POST',
      body: JSON.stringify(details),
    })
  ).json();
  const document = isObject(done) ? done['document'] : null;
  return expect<AdminDocument>(document, shape(document, adminChecks), 'document');
}
