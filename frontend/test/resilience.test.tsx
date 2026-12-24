import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

describe('An API that cannot be reached', () => {
  const offline: Responder = () => Promise.reject(new TypeError('Failed to fetch'));
  // What a host without the /api rewrite answers: the app's own page.
  const htmlPage: Responder = () => new Response('<!doctype html>', { status: 200 });
  const broken: Responder = () => new Response('', { status: 502 });

  it.each([
    ['offline', offline],
    ['a web page instead of JSON', htmlPage],
    ['a bad gateway', broken],
  ])('says so on a document page (%s), not "not found"', async (_name, responder) => {
    renderApp(responder, `#/doc/${documentId}`);
    expect(await screen.findByText('We can’t reach the server')).toBeDefined();
    expect(screen.queryByText('This document could not be found')).toBeNull();
  });

  it('retries from the message', async () => {
    let down = true;
    renderApp((url) => {
      if (url.endsWith('/health')) return json({ status: 'ok' });
      return down
        ? new Response('', { status: 503 })
        : json({ error: { code: 'NOT_FOUND', message: 'no' } }, 404);
    }, `#/doc/${documentId}`);
    await screen.findByText('We can’t reach the server');
    down = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('This document could not be found')).toBeDefined();
  });

  it('says so on the booking pages too, and keeps "not found" for a 404', async () => {
    const booking = '#/booking/7c1d3a52-aaaa-4bbb-8ccc-ddddeeeeffff/' + 'T'.repeat(43);
    renderApp(offline, booking);
    expect(await screen.findByText('We can’t reach the server')).toBeDefined();
    cleanup();
    renderApp(() => new Response('', { status: 404 }), booking);
    expect(await screen.findByText('This booking could not be found.')).toBeDefined();
    cleanup();
    renderApp(offline, '#/sessions');
    expect(await screen.findByText('We can’t reach the server')).toBeDefined();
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
