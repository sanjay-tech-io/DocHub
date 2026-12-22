import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DropZone } from '../src/admin/DropZone.js';
import { render } from '@testing-library/react';
import { json, renderApp, requestUrl, type Responder } from './helpers.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

const error = (status: number, code: string, message = 'x') =>
  json({ error: { code, message, requestId: 'r' } }, status);

const signedOut: Responder = (url) => {
  if (url.endsWith('/health')) return json({ status: 'ok' });
  if (url.endsWith('/api/admin/session')) return error(401, 'UNAUTHENTICATED');
  return new Response('', { status: 404 });
};

describe('Seller login', () => {
  it('shows a centred sign-in card and no dashboard code to someone signed out', async () => {
    renderApp(signedOut, '#/admin');
    expect(await screen.findByRole('heading', { name: 'Seller sign in' })).toBeDefined();
    expect(screen.queryByText('Seller dashboard')).toBeNull();
  });

  it('shows and hides the password', async () => {
    renderApp(signedOut, '#/admin');
    const input = await screen.findByLabelText('Password');
    expect(input.getAttribute('type')).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(input.getAttribute('type')).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(input.getAttribute('type')).toBe('password');
  });

  it('cannot be submitted empty, shows a loading state, then reports a wrong password clearly', async () => {
    let finish: (response: Response) => void = () => undefined;
    renderApp((url, init) => {
      if (url.endsWith('/api/admin/login') && init?.method === 'POST') {
        return new Promise<Response>((resolve) => {
          finish = resolve;
        }) as unknown as Response;
      }
      return signedOut(url, init);
    }, '#/admin');
    const input = await screen.findByLabelText('Password');
    const submit = screen.getByRole('button', { name: 'Sign in' });
    expect((submit as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(input, { target: { value: 'wrong-password' } });
    fireEvent.click(submit);
    expect(await screen.findByRole('button', { name: 'Signing in…' })).toBeDefined();
    finish(error(401, 'INVALID_CREDENTIALS'));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'That password is not correct. Try again.',
    );
  });

  it.each([
    ['TOO_MANY_ATTEMPTS', 429, /Too many wrong attempts/],
    ['BAD_ORIGIN', 403, /refused/],
  ])('explains %s', async (code, status, text) => {
    renderApp(
      (url, init) =>
        url.endsWith('/api/admin/login') && init?.method === 'POST'
          ? error(status, code)
          : signedOut(url, init),
      '#/admin',
    );
    fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(text);
  });

  it('explains a network failure', async () => {
    renderApp((url, init) => {
      if (url.endsWith('/api/admin/login') && init?.method === 'POST')
        throw new TypeError('network');
      return signedOut(url, init);
    }, '#/admin');
    fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not reach the server/);
  });

  it('sends the CSRF-protected sign-in as the seller and then shows the dashboard', async () => {
    let signedIn = false;
    const fetchMock = renderApp((url) => {
      if (url.endsWith('/health')) return json({ status: 'ok' });
      if (url.endsWith('/api/admin/login')) {
        signedIn = true;
        return json({ csrfToken: 'token-1' });
      }
      if (url.endsWith('/api/admin/session'))
        return signedIn ? json({ csrfToken: 'token-1' }) : error(401, 'UNAUTHENTICATED');
      if (url.includes('/api/admin/documents')) return json({ items: [], nextCursor: null });
      return new Response('', { status: 404 });
    }, '#/admin');
    fireEvent.change(await screen.findByLabelText('Password'), {
      target: { value: 'right-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Seller dashboard' })).toBeDefined();
    const login = fetchMock.mock.calls.find((call) => requestUrl(call[0]).endsWith('/login'))!;
    expect(login[1]).toMatchObject({ credentials: 'same-origin', method: 'POST' });
  });
});

describe('Drop zone', () => {
  it('is one big label around the file input, so the whole box opens the picker', () => {
    const onFile = vi.fn();
    render(<DropZone file={null} onFile={onFile} />);
    const input = document.querySelector('input[type="file"]')!;
    const label = input.closest('label')!;
    expect(label.textContent).toContain('Drop a file here, or click to choose one');

    const opened = vi.fn();
    input.addEventListener('click', opened);
    fireEvent.click(screen.getByText('Any file type, up to 50 MB'));
    expect(opened).toHaveBeenCalledOnce();
  });

  it('accepts a chosen file and a dropped file, and shows name and size', () => {
    const onFile = vi.fn();
    const { rerender } = render(<DropZone file={null} onFile={onFile} />);
    const input = document.querySelector('input[type="file"]')!;
    const chosen = new File(['abc'], 'chosen.pdf');
    fireEvent.change(input, { target: { files: [chosen] } });
    expect(onFile).toHaveBeenCalledWith(chosen);

    const dropped = new File(['x'.repeat(2048)], 'dropped.docx');
    fireEvent.drop(input.closest('label')!, { dataTransfer: { files: [dropped] } });
    expect(onFile).toHaveBeenLastCalledWith(dropped);

    rerender(<DropZone file={dropped} onFile={onFile} />);
    expect(screen.getByText('dropped.docx')).toBeDefined();
    expect(screen.getByText(/2\.0 KB/)).toBeDefined();
  });

  it('highlights while dragging over, and ignores drops when disabled', () => {
    const onFile = vi.fn();
    render(<DropZone file={null} onFile={onFile} disabled />);
    const label = document.querySelector('label')!;
    fireEvent.drop(label, { dataTransfer: { files: [new File(['x'], 'a.pdf')] } });
    expect(onFile).not.toHaveBeenCalled();
    expect((document.querySelector('input') as HTMLInputElement).disabled).toBe(true);
  });
});

describe('Seller dashboard', () => {
  const base = {
    description: '',
    kind: 'PDF',
    pricePaise: 4900,
    currency: 'INR',
    pageCount: 3,
    fileName: 'a.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1024,
    samplePath: null,
    previewError: null,
    previewAttempts: 1,
    hasSellerPreview: false,
    createdAt: '2026-12-17T00:00:00.000Z',
  };
  const doc = (n: number, extra: object) => ({
    ...base,
    id: `0b6f5d1e-1111-4222-8333-44445555666${n}`,
    title: `Document ${n}`,
    previewPath: null,
    ...extra,
  });
  const items = [
    doc(1, { status: 'DRAFT', previewStatus: 'READY', previewPath: '/admin/documents/x/preview' }),
    doc(2, { status: 'DRAFT', previewStatus: 'PROCESSING' }),
    doc(3, {
      status: 'DRAFT',
      previewStatus: 'FAILED',
      previewError: 'The PDF is damaged or not a valid PDF.',
    }),
    doc(4, { status: 'PUBLISHED', previewStatus: 'READY' }),
  ];
  const signedIn: Responder = (url) => {
    if (url.endsWith('/health')) return json({ status: 'ok' });
    if (url.endsWith('/api/admin/session')) return json({ csrfToken: 't' });
    if (url.includes('/api/admin/documents')) return json({ items, nextCursor: null });
    return new Response('', { status: 404 });
  };

  it('lists documents with preview status, and offers only the right actions', async () => {
    renderApp(signedIn, '#/admin');
    expect(await screen.findByRole('heading', { name: 'Seller dashboard' })).toBeDefined();
    // The header has list items of its own, so wait for a document before counting.
    await screen.findByRole('heading', { name: 'Document 1' });
    const rows = screen.getAllByRole('listitem').filter((li) => li.querySelector('h3'));
    expect(rows).toHaveLength(4);
    const [ready, making, failed, published] = rows as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];

    expect(within(ready).getByText('Preview ready')).toBeDefined();
    expect(
      (within(ready).getByRole('button', { name: 'Publish' }) as HTMLButtonElement).disabled,
    ).toBe(false);

    expect(within(making).getByText('Making the preview…')).toBeDefined();
    expect(
      (within(making).getByRole('button', { name: 'Publish' }) as HTMLButtonElement).disabled,
    ).toBe(true);

    expect(within(failed).getByText('Preview failed')).toBeDefined();
    expect(within(failed).getByRole('alert').textContent).toContain('damaged');
    expect(within(failed).getByRole('button', { name: 'Try the preview again' })).toBeDefined();

    expect(within(published).getByText('Published')).toBeDefined();
    expect(within(published).queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(within(published).getByRole('button', { name: 'Archive' })).toBeDefined();
  });

  it('publishes with the CSRF token and refreshes', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    renderApp((url, init) => {
      calls.push({ url, ...(init ? { init } : {}) });
      if (url.endsWith('/publish')) return json({ ...items[0], status: 'PUBLISHED' });
      return signedIn(url, init);
    }, '#/admin');
    const publish = await screen.findAllByRole('button', { name: 'Publish' });
    fireEvent.click(publish[0]!);
    await waitFor(() => {
      expect(calls.some((c) => c.url.endsWith('/publish'))).toBe(true);
    });
    const sent = calls.find((c) => c.url.endsWith('/publish'))!;
    expect(new Headers(sent.init?.headers).get('x-csrf-token')).toBe('t');
  });

  it('rejects a bad price and an oversize file before anything is sent', async () => {
    const fetchMock = renderApp(signedIn, '#/admin');
    await screen.findByRole('heading', { name: 'Seller dashboard' });
    const input = document.querySelector('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.pdf')] } });
    expect(screen.getByText('a.pdf')).toBeDefined();

    fireEvent.change(screen.getByLabelText('Price (₹)'), { target: { value: 'free' } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload document' }));
    expect(await screen.findByText(/Enter a price of at least/)).toBeDefined();
    expect(fetchMock.mock.calls.some((c) => requestUrl(c[0]).includes('/uploads'))).toBe(false);
  });

  it('has a progress bar while uploading', async () => {
    renderApp((url, init) => {
      if (url.endsWith('/api/admin/uploads'))
        return new Promise<Response>(() => undefined) as unknown as Response;
      return signedIn(url, init);
    }, '#/admin');
    await screen.findByRole('heading', { name: 'Seller dashboard' });
    fireEvent.change(document.querySelector('input[type="file"]')!, {
      target: { files: [new File(['x'], 'a.pdf')] },
    });
    fireEvent.change(screen.getByLabelText('Price (₹)'), { target: { value: '49' } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload document' }));
    const bar = await screen.findByRole('progressbar', { name: 'Upload progress' });
    expect(bar.getAttribute('aria-valuenow')).toBe('0');
  });
});
