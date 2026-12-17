import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';

function renderApp(respond: () => Promise<Response>) {
  const fetchMock = vi.fn<typeof fetch>(respond);
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('calls only /health and shows that the API is up', async () => {
    const fetchMock = renderApp(() => Promise.resolve(Response.json({ status: 'ok' })));
    expect(await screen.findByText('API is up')).toBeDefined();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toMatch(/\/health$/);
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
