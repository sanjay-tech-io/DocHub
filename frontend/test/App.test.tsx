import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detail, documentId, json, publicApi, renderApp, requestUrl, summary } from './helpers.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

describe('Header navigation', () => {
  const nav = () => within(screen.getByRole('navigation', { name: 'Main' }));

  it('lists Home, Sessions then Seller, and the logo goes home', () => {
    renderApp(publicApi);
    expect(
      nav()
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['Home', 'Sessions', 'Seller']);
    const logo = screen.getAllByRole('link', { name: 'DocStore' })[0]!;
    expect(logo.getAttribute('href')).toBe('#/');
  });

  it('marks Home as current on the home page', () => {
    renderApp(publicApi);
    expect(nav().getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
    expect(nav().getByRole('link', { name: 'Seller' }).hasAttribute('aria-current')).toBe(false);
  });

  it('keeps Home current on a document page', async () => {
    renderApp(publicApi, `#/doc/${documentId}`);
    expect(await screen.findByRole('heading', { level: 1 })).toBeDefined();
    expect(nav().getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
    expect(nav().getByRole('link', { name: 'Seller' }).hasAttribute('aria-current')).toBe(false);
  });

  it('marks Seller as current on the seller pages, and follows the address', () => {
    renderApp(publicApi);
    window.location.hash = '#/admin';
    fireEvent(window, new HashChangeEvent('hashchange'));
    expect(nav().getByRole('link', { name: 'Seller' }).getAttribute('aria-current')).toBe('page');
    expect(nav().getByRole('link', { name: 'Home' }).hasAttribute('aria-current')).toBe(false);
  });
});

describe('Home', () => {
  it('has a hero, search, the three steps and a footer', async () => {
    renderApp(publicApi);
    expect(screen.getByRole('heading', { level: 1, name: /See the first page/ })).toBeDefined();
    expect(screen.getByRole('search')).toBeDefined();
    expect(screen.getByLabelText('Search documents')).toBeDefined();
    const steps = within(screen.getByRole('heading', { name: 'How it works' }).parentElement!);
    expect(steps.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Preview'),
      expect.stringContaining('Pay'),
      expect.stringContaining('Download'),
    ]);
    expect(screen.getByRole('contentinfo')).toBeDefined();
    expect(await screen.findByText('API is up')).toBeDefined();
  });

  it('shows loading skeletons, then cards with preview, type and price', async () => {
    renderApp(publicApi);
    expect(screen.getByLabelText('Loading documents')).toBeDefined();
    const card = await screen.findByRole('link', { name: /GST filing guide/ });
    expect(card.getAttribute('href')).toBe(`#/doc/${documentId}`);
    expect(within(card).getByText('PDF')).toBeDefined();
    expect(within(card).getByText('4 pages')).toBeDefined();
    expect(within(card).getByText('₹49.00')).toBeDefined();
    expect(within(card).getByAltText('First page of GST filing guide').getAttribute('src')).toMatch(
      /\/documents\/.*\/preview$/,
    );
  });

  it('shows an empty state', async () => {
    renderApp((url) =>
      url.endsWith('/health') ? json({ status: 'ok' }) : json({ items: [], nextCursor: null }),
    );
    expect(await screen.findByText('Nothing here yet')).toBeDefined();
  });

  it('shows an error with a working retry', async () => {
    let fail = true;
    renderApp((url) => {
      if (url.endsWith('/health')) return json({ status: 'ok' });
      return fail
        ? new Response('', { status: 500 })
        : json({ items: [summary], nextCursor: null });
    });
    const alert = await screen.findByText('The documents could not be loaded.');
    expect(alert).toBeDefined();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: /GST filing guide/ })).toBeDefined();
  });

  it('searches the loaded documents in the browser, and can be cleared', async () => {
    const other = {
      ...summary,
      id: '1b6f5d1e-1111-4222-8333-444455556666',
      title: 'Wedding invitation pack',
      description: 'Editable templates',
    };
    renderApp((url) =>
      url.endsWith('/health')
        ? json({ status: 'ok' })
        : json({ items: [summary, other], nextCursor: null }),
    );
    await screen.findByRole('link', { name: /GST filing guide/ });
    const box = screen.getByLabelText('Search documents');

    fireEvent.change(box, { target: { value: 'wedding' } });
    expect(screen.queryByRole('link', { name: /GST filing guide/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Wedding invitation/ })).toBeDefined();

    fireEvent.change(box, { target: { value: 'worked examples' } }); // matches a description
    expect(screen.getByRole('link', { name: /GST filing guide/ })).toBeDefined();

    fireEvent.change(box, { target: { value: 'nonexistent' } });
    expect(screen.getByText(/No documents match/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getAllByRole('link', { name: /GST|Wedding/ })).toHaveLength(2);
  });

  it('only talks to the public API: no seller code or requests for a visitor', async () => {
    const fetchMock = renderApp(publicApi);
    await screen.findByRole('link', { name: /GST filing guide/ });
    const urls = fetchMock.mock.calls.map((call) => requestUrl(call[0]));
    expect(urls.every((url) => /\/(health|documents)/.test(url))).toBe(true);
  });

  it('shows unreachable when the API cannot be reached or answers wrongly', async () => {
    renderApp(() => new Response('', { status: 500 }));
    expect(await screen.findByText('API is unreachable')).toBeDefined();
    cleanup();
    renderApp(() => json({ hello: 1 }));
    expect(await screen.findByText('API is unreachable')).toBeDefined();
  });
});

describe('Document page', () => {
  const open = (body: object = detail) =>
    renderApp(
      (url) => (url.includes(`/documents/${documentId}`) ? json(body) : json({ status: 'ok' })),
      `#/doc/${documentId}`,
    );

  it('shows the large page 1 preview and locks every other page', async () => {
    open();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'GST filing guide' }),
    ).toBeDefined();
    expect(screen.getByAltText('Page 1 of GST filing guide')).toBeDefined();
    const locked = screen.getByRole('list', { name: 'Locked pages' });
    expect(within(locked).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('Page 2 is locked')).toBeDefined();
    expect(screen.getByText('Page 4 is locked')).toBeDefined();
    expect(screen.queryByText('Page 1 is locked')).toBeNull();
    expect(screen.getByText('Full file unlocks after payment')).toBeDefined();
  });

  it('keeps the price and a disabled Buy button always available', async () => {
    open();
    await screen.findByRole('heading', { level: 1, name: 'GST filing guide' });
    const buttons = screen.getAllByRole('button', { name: 'Payments coming soon' });
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText('₹49.00').length).toBeGreaterThan(0);
  });

  it('still shows a locked panel when the page count is unknown', async () => {
    open({ ...detail, pageCount: null });
    expect(await screen.findByText('Full file unlocks after payment')).toBeDefined();
    expect(screen.getByText('The number of pages is not known.')).toBeDefined();
    expect(screen.queryByRole('list', { name: 'Locked pages' })).toBeNull();
  });

  it('shows a locked panel for a one-page document and for a file with no preview', async () => {
    open({ ...detail, pageCount: 1 });
    expect(await screen.findByText('Full file unlocks after payment')).toBeDefined();
    expect(screen.getByText(/one page/)).toBeDefined();
    cleanup();
    open({ ...detail, kind: 'OTHER', pageCount: null, previewPath: null, fileName: 'plans.dwg' });
    expect(await screen.findByText('Full file unlocks after payment')).toBeDefined();
    expect(screen.getByText('There is no preview for this kind of file.')).toBeDefined();
    expect(screen.queryByAltText(/Page 1 of/)).toBeNull();
  });

  it('summarises a very long document instead of drawing hundreds of placeholders', async () => {
    open({ ...detail, pageCount: 300 });
    await screen.findByRole('list', { name: 'Locked pages' });
    expect(screen.getByText('…and 279 more locked pages.')).toBeDefined();
  });

  it('offers a free sample only when there is one', async () => {
    open({ ...detail, samplePath: `/documents/${documentId}/sample` });
    const link = await screen.findByRole('link', { name: /free sample/ });
    expect(link.getAttribute('href')).toMatch(/\/sample$/);
  });

  it('says so when the document is not found', async () => {
    renderApp(
      (url) =>
        url.includes('/documents/') ? new Response('', { status: 404 }) : json({ status: 'ok' }),
      `#/doc/${documentId}`,
    );
    expect(await screen.findByText('This document could not be found')).toBeDefined();
  });
});
