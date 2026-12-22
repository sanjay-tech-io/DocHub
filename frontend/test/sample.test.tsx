import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { upcomingDays } from '../src/sample/days.js';
import { publicApi, renderApp } from './helpers.js';

const NOTICE = 'This is a sample. Payments are switched off here.';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

async function open(hash = '#/sample') {
  const fetchMock = renderApp(publicApi, hash);
  await screen.findByRole('heading', { level: 1, name: 'Sample Creator Studio' });
  return fetchMock;
}
const tab = (name: string) => screen.getByRole('tab', { name });
const selected = () => within(screen.getByRole('region', { name: 'Selected product' }));
const booking = () => within(screen.getByRole('region', { name: 'Your booking' }));
const day = (index: number) => within(screen.getAllByRole('group')[index]!);

describe('Sample storefront', () => {
  it('says plainly that it is a sample', async () => {
    await open();
    expect(screen.getByText('SAMPLE')).toBeDefined();
    expect(
      screen.getByText('This is a sample storefront. Nothing here can be bought.'),
    ).toBeDefined();
  });

  it('never calls fetch, whatever is clicked', async () => {
    const fetchMock = await open();
    fireEvent.click(screen.getByRole('button', { name: 'Buy and download' }));
    fireEvent.click(tab('1-on-1 sessions'));
    fireEvent.click(day(0).getByRole('button', { name: '10:00' }));
    fireEvent.click(screen.getByRole('button', { name: 'Book and pay' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Tabs', () => {
  it('follow the arrow, Home and End keys, and keep the choice in the address', async () => {
    await open();
    const products = tab('Digital products');
    const sessions = tab('1-on-1 sessions');
    expect(products.getAttribute('aria-selected')).toBe('true');
    expect(sessions.getAttribute('tabindex')).toBe('-1');

    for (const [key, from, to, id] of [
      ['ArrowRight', products, sessions, 'sessions'],
      ['ArrowRight', sessions, products, 'products'],
      ['ArrowLeft', products, sessions, 'sessions'],
      ['Home', sessions, products, 'products'],
      ['End', products, sessions, 'sessions'],
    ] as const) {
      fireEvent.keyDown(from, { key });
      expect(to.getAttribute('aria-selected')).toBe('true');
      expect(from.getAttribute('aria-selected')).toBe('false');
      expect(document.activeElement).toBe(to);
      expect(window.location.hash).toBe(`#/sample?tab=${id}`);
    }
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe('tab-sessions');
  });

  it('open the one named in the address', async () => {
    await open('#/sample?tab=sessions');
    expect(tab('1-on-1 sessions').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Choose a time on the left to continue.')).toBeDefined();
  });
});

describe('Product selection', () => {
  it('starts on the first of six and follows the card pressed', async () => {
    await open();
    const cards = screen.getAllByRole('button', { name: /PAGE 1 PREVIEW/ });
    expect(cards).toHaveLength(6);
    expect(cards[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(selected().getByRole('heading', { name: 'Freelance Contract Kit' })).toBeDefined();

    fireEvent.click(cards[2]!);
    expect(cards[2]!.getAttribute('aria-pressed')).toBe('true');
    expect(cards[0]!.getAttribute('aria-pressed')).toBe('false');
    expect(selected().getByRole('heading', { name: 'Brand Identity Workbook' })).toBeDefined();
    expect(selected().getByText('₹1,199')).toBeDefined();
  });

  it('shows the sample notice on Buy, and drops it for another product', async () => {
    await open();
    expect(screen.queryByText(NOTICE)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Buy and download' }));
    expect(selected().getByRole('status').textContent).toBe(NOTICE);
    fireEvent.click(screen.getByRole('button', { name: /Content Planner/ }));
    expect(screen.queryByText(NOTICE)).toBeNull();
  });
});

describe('Slot selection', () => {
  it('has three days with four slots, the fixed ones taken', async () => {
    await open('#/sample?tab=sessions');
    const taken = [0, 1, 2].map((index) =>
      day(index)
        .getAllByRole<HTMLButtonElement>('button')
        .map((button) => button.disabled),
    );
    expect(taken).toEqual([
      [false, true, false, false],
      [false, false, true, false],
      [true, false, false, true],
    ]);
  });

  it('fills the booking panel, and only then offers to pay', async () => {
    await open('#/sample?tab=sessions');
    expect(screen.queryByRole('button', { name: 'Book and pay' })).toBeNull();

    const slot = day(1).getByRole('button', { name: '11:30' });
    fireEvent.click(slot);
    expect(slot.getAttribute('aria-pressed')).toBe('true');
    const short = screen.getAllByRole('group')[1]!.getAttribute('aria-label')!;
    expect(booking().getByText(`${short} · 11:30 IST`)).toBeDefined();
    fireEvent.click(booking().getByRole('button', { name: 'Book and pay' }));
    expect(booking().getByRole('status').textContent).toBe(NOTICE);

    fireEvent.click(day(0).getByRole('button', { name: '14:00' }));
    expect(slot.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it('keeps the choice while looking at the other tab', async () => {
    await open('#/sample?tab=sessions');
    fireEvent.click(day(0).getByRole('button', { name: '17:00' }));
    fireEvent.click(tab('Digital products'));
    fireEvent.click(tab('1-on-1 sessions'));
    expect(day(0).getByRole('button', { name: '17:00' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('Sample dates', () => {
  it('are the three days after today in India', () => {
    expect(upcomingDays(new Date('2026-12-22T06:00:00Z')).map((d) => d.short)).toEqual([
      'Wed, 23 Dec',
      'Thu, 24 Dec',
      'Fri, 25 Dec',
    ]);
  });

  it('count from the Indian date when UTC is still on the day before, across a year end', () => {
    // 19:00 UTC on 31 December is already 00:30 on 1 January in India.
    expect(upcomingDays(new Date('2026-12-31T19:00:00Z'))[0]).toEqual({
      key: '2027-01-02',
      weekday: 'Saturday',
      dateLine: '2 January',
      short: 'Sat, 2 Jan',
    });
  });
});
