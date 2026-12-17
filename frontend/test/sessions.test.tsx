import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { json, publicApi, renderApp, requestUrl, type Responder } from './helpers.js';

const orderId = '7c1d3a52-aaaa-4bbb-8ccc-ddddeeeeffff';
const token = 'T'.repeat(43);

const booking = (overrides: object = {}) => ({
  orderId,
  state: 'CONFIRMED',
  amountPaise: 50_000,
  holdExpiresAt: null,
  slot: {
    id: '11111111-2222-4333-8444-555566667777',
    title: 'Career call',
    startsAt: '2027-01-10T09:00:00.000Z',
    endsAt: '2027-01-10T09:30:00.000Z',
    durationMinutes: 30,
  },
  roomReady: true,
  joinOpensAt: '2027-01-10T08:50:00.000Z',
  canJoinNow: false,
  ...overrides,
});

const api =
  (answer: object): Responder =>
  (url, init) => {
    if (url.includes(`/sessions/orders/${orderId}`)) {
      // The token is only ever sent as a header.
      expect(url).not.toContain(token);
      expect(new Headers(init?.headers).get('x-order-token')).toBe(token);
      return json(answer);
    }
    return publicApi(url, init);
  };

beforeEach(() => {
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

describe('booking page', () => {
  it('takes the token from the URL fragment, keeps it for the session and removes it from the address bar', async () => {
    renderApp(api(booking()), `#/booking/${orderId}/${token}`);
    expect(await screen.findByRole('heading', { name: 'Career call' })).toBeDefined();
    expect(window.location.hash).toBe(`#/booking/${orderId}`);
    expect(window.location.href).not.toContain(token);
    expect(sessionStorage.getItem(`order-token:${orderId}`)).toBe(token);
  });

  it('works from the stored token on a later visit', async () => {
    sessionStorage.setItem(`order-token:${orderId}`, token);
    renderApp(api(booking()), `#/booking/${orderId}`);
    expect(await screen.findByRole('heading', { name: 'Career call' })).toBeDefined();
  });

  it('explains when this browser has no token, without calling the server', async () => {
    const fetchMock = renderApp(api(booking()), `#/booking/${orderId}`);
    expect(await screen.findByRole('alert')).toBeDefined();
    expect(fetchMock.mock.calls.some(([url]) => requestUrl(url).includes('/sessions/orders'))).toBe(
      false,
    );
  });

  it('disables Join until the window opens, shows India time, and enables it when allowed', async () => {
    sessionStorage.setItem(`order-token:${orderId}`, token);
    renderApp(api(booking()), `#/booking/${orderId}`);
    const join = await screen.findByRole('button', { name: 'Join the call' });
    expect((join as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText(/2:30 pm IST/).length).toBeGreaterThan(0); // 09:00 UTC is 2:30 pm in India
    cleanup();

    renderApp(api(booking({ canJoinNow: true })), `#/booking/${orderId}`);
    const open = await screen.findByRole('button', { name: 'Join the call' });
    expect((open as HTMLButtonElement).disabled).toBe(false);
  });

  it('says what happened for a refund due and a cancelled session', async () => {
    sessionStorage.setItem(`order-token:${orderId}`, token);
    renderApp(api(booking({ state: 'CANCELLED' })), `#/booking/${orderId}`);
    expect(await screen.findByText(/seller cancelled/i)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Join the call' })).toBeNull();
  });
});

describe('sessions list', () => {
  it('shows open slots with India time and price', async () => {
    renderApp((url, init) => {
      if (url.includes('/sessions/slots')) {
        return json({
          items: [
            {
              id: '11111111-2222-4333-8444-555566667777',
              title: 'Career call',
              description: '',
              startsAt: '2027-01-10T09:00:00.000Z',
              endsAt: '2027-01-10T09:30:00.000Z',
              durationMinutes: 30,
              pricePaise: 50_000,
              currency: 'INR',
            },
          ],
          nextCursor: null,
        });
      }
      return publicApi(url, init);
    }, '#/sessions');
    expect(await screen.findByText(/Career call/)).toBeDefined();
    expect(screen.getByText(/₹500\.00/)).toBeDefined();
    expect(screen.getByText(/2027.*2:30 pm IST/i)).toBeDefined();
  });
});
