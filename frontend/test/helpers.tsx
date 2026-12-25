import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import { App } from '../src/App.js';
import { resetWake } from '../src/wake.js';

// jsdom does not implement scrolling.
window.scrollTo = () => undefined;

export const documentId = '0b6f5d1e-1111-4222-8333-444455556666';

export const summary = {
  id: documentId,
  title: 'GST filing guide',
  description: 'Step by step, with worked examples.',
  kind: 'PDF',
  pricePaise: 4900,
  currency: 'INR',
  pageCount: 4,
  previewPath: `/documents/${documentId}/preview`,
};

export const detail = {
  ...summary,
  fileName: 'gst-guide.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 2_097_152,
  samplePath: null,
};

export function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

export type Responder = (url: string, init?: RequestInit) => Promise<Response> | Response;

/** Renders the whole app with `fetch` answered by `respond`. */
export function renderApp(respond: Responder, hash = '') {
  resetWake();
  window.location.hash = hash;
  const fetchMock = vi.fn<typeof fetch>((input, init) =>
    Promise.resolve(respond(requestUrl(input), init)),
  );
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
  return fetchMock;
}

export const json = (body: unknown, status = 200): Response => Response.json(body, { status });

export const publicApi: Responder = (url) => {
  if (url.endsWith('/health')) return json({ status: 'ok' });
  if (url.includes(`/documents/${documentId}`)) return json(detail);
  if (url.includes('/documents')) return json({ items: [summary], nextCursor: null });
  return new Response('', { status: 404 });
};
