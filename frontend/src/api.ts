import {
  adminDocumentListSchema,
  adminDocumentSchema,
  completeUploadResponseSchema,
  documentListSchema,
  healthResponseSchema,
  publicDocumentSchema,
  sessionResponseSchema,
  signedUploadSchema,
  errorResponseSchema,
  type AdminDocument,
  type AdminDocumentList,
  type CompleteUpload,
  type DocumentList,
  type HealthResponse,
  type PublicDocument,
  type RequestUpload,
} from '@docstore/shared';

const configured = import.meta.env['VITE_API_URL'] as string | undefined;
if (import.meta.env.PROD && !configured) throw new Error('VITE_API_URL must be set at build time');

/** Public calls go straight to the API. */
export const API_URL = configured ?? 'http://localhost:3000';
/**
 * Admin calls go through this site's own address (`/api`, proxied to the API by Vercel or by
 * Vite), so the session cookie is first-party and survives blocked third-party cookies.
 */
export const ADMIN_BASE = '/api/admin';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function failure(response: Response): Promise<ApiError> {
  const parsed = errorResponseSchema.safeParse(await response.json().catch(() => null));
  return parsed.success
    ? new ApiError(response.status, parsed.data.error.code, parsed.data.error.message)
    : new ApiError(response.status, 'UNKNOWN', `The request failed (${response.status}).`);
}

function timeout(signal?: AbortSignal): AbortSignal {
  return signal
    ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
    : AbortSignal.timeout(15_000);
}

export async function fetchHealth(signal: AbortSignal): Promise<HealthResponse> {
  const response = await fetch(`${API_URL}/health`, { signal: timeout(signal) });
  if (!response.ok) throw new Error(`health check returned ${response.status}`);
  return healthResponseSchema.parse(await response.json());
}

export async function fetchDocuments(signal: AbortSignal, cursor?: string): Promise<DocumentList> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  const response = await fetch(`${API_URL}/documents${query}`, { signal: timeout(signal) });
  if (!response.ok) throw await failure(response);
  return documentListSchema.parse(await response.json());
}

export async function fetchDocument(id: string, signal: AbortSignal): Promise<PublicDocument> {
  const response = await fetch(`${API_URL}/documents/${id}`, { signal: timeout(signal) });
  if (!response.ok) throw await failure(response);
  return publicDocumentSchema.parse(await response.json());
}

// --- Admin ---------------------------------------------------------------------------

let csrfToken = '';

async function admin(path: string, init: RequestInit = {}): Promise<Response> {
  const method = init.method ?? 'GET';
  const headers = new Headers(init.headers);
  if (method !== 'GET') {
    headers.set('x-csrf-token', csrfToken);
    if (init.body) headers.set('content-type', 'application/json');
  }
  const response = await fetch(`${ADMIN_BASE}${path}`, {
    ...init,
    headers,
    credentials: 'same-origin',
    signal: timeout(init.signal ?? undefined),
  });
  if (!response.ok) throw await failure(response);
  return response;
}

export async function adminLogin(password: string): Promise<void> {
  const response = await admin('/login', { method: 'POST', body: JSON.stringify({ password }) });
  csrfToken = sessionResponseSchema.parse(await response.json()).csrfToken;
}

/** Resolves if a session exists (and learns its CSRF token); rejects with 401 otherwise. */
export async function adminSession(): Promise<void> {
  const response = await admin('/session');
  csrfToken = sessionResponseSchema.parse(await response.json()).csrfToken;
}

export async function adminLogout(): Promise<void> {
  await admin('/logout', { method: 'POST' });
  csrfToken = '';
}

export async function adminDocuments(): Promise<AdminDocumentList> {
  const response = await admin('/documents?limit=60');
  return adminDocumentListSchema.parse(await response.json());
}

export async function adminAction(
  id: string,
  action: 'publish' | 'archive' | 'retry-preview',
): Promise<AdminDocument> {
  const response = await admin(`/documents/${id}/${action}`, { method: 'POST' });
  return adminDocumentSchema.parse(await response.json());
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
  const signed = signedUploadSchema.parse(
    await (await admin('/uploads', { method: 'POST', body: JSON.stringify(request) })).json(),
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
  const done = await admin(`/uploads/${signed.uploadId}/complete`, {
    method: 'POST',
    body: JSON.stringify(details),
  });
  return completeUploadResponseSchema.parse(await done.json()).document;
}
