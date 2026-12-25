import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { lazy, Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../src/components/ErrorBoundary.js';
import { documentId, json, renderApp, type Responder } from './helpers.js';

// One page that fails as soon as it renders, to see that the app catches it.
vi.mock('../src/pages/ComingSoon.js', () => ({
  default: () => {
    throw new Error('broken page');
  },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.location.hash = '';
});

describe('API base URL', () => {
  const load = async () => {
    vi.resetModules();
    return (await import('../src/api.js')).API_URL;
  };

  it('is the site’s own /api in production, unless VITE_API_URL says otherwise', async () => {
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_API_URL', '');
    expect(await load()).toBe('/api');
    vi.stubEnv('VITE_API_URL', 'https://api.example.com');
    expect(await load()).toBe('https://api.example.com');
  });

  it('is the local backend in development', async () => {
    vi.stubEnv('PROD', false);
    vi.stubEnv('VITE_API_URL', '');
    expect(await load()).toBe('http://localhost:3000');
  });
});

const WAKING = 'The server is waking up, this can take up to a minute';
const booking = '#/booking/7c1d3a52-aaaa-4bbb-8ccc-ddddeeeeffff/' + 'T'.repeat(43);

const offline: Responder = () => Promise.reject(new TypeError('Failed to fetch'));
// What a host without the /api rewrite answers: the app's own page.
const htmlPage: Responder = () => new Response('<!doctype html>', { status: 200 });
const broken: Responder = () => new Response('', { status: 502 });

describe('An API that cannot be reached', () => {
  it('says so on a document page (a web page instead of JSON), not "not found"', async () => {
    renderApp(htmlPage, `#/doc/${documentId}`);
    expect(await screen.findByText('We can’t reach the server')).toBeDefined();
    expect(screen.queryByText('This document could not be found')).toBeNull();
  });

  it('says so once the server has answered before', async () => {
    renderApp(
      (url) => (url.endsWith('/health') ? json({ status: 'ok' }) : broken(url)),
      '#/sessions',
    );
    expect(await screen.findByText('We can’t reach the server')).toBeDefined();
    expect(screen.queryByText(WAKING)).toBeNull();
  });

  it('keeps "not found" for a 404', async () => {
    renderApp(() => new Response('', { status: 404 }), booking);
    expect(await screen.findByText('This booking could not be found.')).toBeDefined();
  });
});

describe('A server that is waking up', () => {
  const missing = () => json({ error: { code: 'NOT_FOUND', message: 'no' } }, 404);

  it.each([
    ['offline', offline],
    ['a 502', broken],
    ['a 503', () => new Response('', { status: 503 })],
    ['a 504', () => new Response('', { status: 504 })],
  ] satisfies [string, Responder][])(
    'shows the message instead of an error (%s)',
    async (_name, responder) => {
      for (const hash of [`#/doc/${documentId}`, booking, '#/sessions', '#/admin']) {
        renderApp(responder, hash);
        expect(await screen.findByText(WAKING)).toBeDefined();
        // Whatever error the page holds is hidden.
        expect(screen.queryByRole('alert')).toBeNull();
        cleanup();
      }
    },
  );

  it('loads the page from the retry button', async () => {
    let down = true;
    renderApp(() => (down ? new Response('', { status: 503 }) : missing()), `#/doc/${documentId}`);
    await screen.findByText(WAKING);
    down = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('This document could not be found')).toBeDefined();
    expect(screen.queryByText(WAKING)).toBeNull();
  });

  it('appears after 5 seconds of silence, and goes when the answer comes', async () => {
    vi.useFakeTimers();
    const waiting: ((response: Response) => void)[] = [];
    renderApp(
      () => new Promise<Response>((resolve) => waiting.push(resolve)),
      `#/doc/${documentId}`,
    );
    await act(() => vi.advanceTimersByTimeAsync(4_900));
    expect(screen.queryByText(WAKING)).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.getByText(WAKING)).toBeDefined();
    await act(async () => {
      for (const resolve of waiting) resolve(missing());
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(screen.queryByText(WAKING)).toBeNull();
  });

  it('retries by itself', async () => {
    vi.useFakeTimers();
    let down = true;
    renderApp(() => (down ? new Response('', { status: 502 }) : missing()), `#/doc/${documentId}`);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.getByText(WAKING)).toBeDefined();
    down = false;
    await act(() => vi.advanceTimersByTimeAsync(5_100));
    expect(screen.getByText('This document could not be found')).toBeDefined();
    expect(screen.queryByText(WAKING)).toBeNull();
  });
});

describe('The catch-all error screen', () => {
  it('replaces a page that fails to render, keeps the nav, and clears on leaving', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderApp(() => json({ status: 'ok' }), '#/start');
    expect(await screen.findByText('This page could not be loaded')).toBeDefined();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeDefined();
    window.location.hash = '#/';
    fireEvent(window, new HashChangeEvent('hashchange'));
    expect(
      await screen.findByRole('heading', { level: 1, name: /Sell your know-how/ }),
    ).toBeDefined();
  });

  it('catches a lazy chunk that does not download', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Missing = lazy(() => Promise.reject(new TypeError('Failed to fetch module')));
    render(
      <ErrorBoundary resetKey="a">
        <Suspense fallback={null}>
          <Missing />
        </Suspense>
      </ErrorBoundary>,
    );
    expect(await screen.findByText('This page could not be loaded')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeDefined();
  });
});
