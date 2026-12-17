import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';

const documentId = '0b6f5d1e-1111-4222-8333-444455556666';
const summary = {
  id: documentId,
  title: 'Tax guide',
  description: '',
  kind: 'PDF',
  pricePaise: 4900,
  currency: 'INR',
  pageCount: 4,
  previewPath: `/documents/${documentId}/preview`,
};

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

function renderApp(
  respond: (url: string) => Promise<Response>,
  hash = '',
): ReturnType<typeof vi.fn<typeof fetch>> {
  window.location.hash = hash;
  const fetchMock = vi.fn<typeof fetch>((input) => respond(requestUrl(input)));
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
  return fetchMock;
}

const api = (url: string): Promise<Response> => {
  if (url.endsWith('/health')) return Promise.resolve(Response.json({ status: 'ok' }));
  if (url.includes(`/documents/${documentId}`)) {
    return Promise.resolve(
      Response.json({
        ...summary,
        fileName: 'tax-guide.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 2048,
        samplePath: null,
      }),
    );
  }
  if (url.includes('/documents')) {
    return Promise.resolve(Response.json({ items: [summary], nextCursor: null }));
  }
  return Promise.resolve(new Response('', { status: 404 }));
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

describe('App', () => {
  it('shows that the API is up and lists the catalog with a preview image', async () => {
    const fetchMock = renderApp(api);
    expect(await screen.findByText('API is up')).toBeDefined();
    expect(await screen.findByText('Tax guide')).toBeDefined();
    expect(screen.getByText('₹49.00')).toBeDefined();
    const image = screen.getByAltText('Preview of Tax guide');
    expect(image.getAttribute('src')).toMatch(/\/documents\/.*\/preview$/);
    const urls = fetchMock.mock.calls.map((call) => requestUrl(call[0]));
    expect(urls.every((url) => /\/(health|documents)/.test(url))).toBe(true);
  });

  it('shows page 1 and locks every other page with the price', async () => {
    renderApp(api, `#/doc/${documentId}`);
    expect(await screen.findByText('Tax guide', { selector: 'h2' })).toBeDefined();
    const locked = screen.getByRole('list', { name: 'Locked pages' });
    expect(locked.querySelectorAll('li')).toHaveLength(3);
    expect(screen.getByText('Page 2 is locked')).toBeDefined();
    expect(screen.getByText('Page 4 is locked')).toBeDefined();
    expect(screen.queryByText('Page 1 is locked')).toBeNull();
  });

  it('does not download the seller area for visitors', async () => {
    const fetchMock = renderApp(api);
    await screen.findByText('Tax guide');
    expect(fetchMock.mock.calls.some((call) => requestUrl(call[0]).includes('/api/admin'))).toBe(
      false,
    );
  });

  it.each([
    ['cannot be reached', () => Promise.reject(new TypeError('network'))],
    ['answers with an error', () => Promise.resolve(new Response('', { status: 500 }))],
    ['answers with the wrong shape', () => Promise.resolve(Response.json({ hello: 1 }))],
  ])('shows unreachable when the API %s', async (_name, respond) => {
    renderApp(respond);
    expect(await screen.findByText('API is unreachable')).toBeDefined();
  });
});
