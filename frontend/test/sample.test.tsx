import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SESSION_TYPES } from '../src/sample/dashboard/sampleDashboard.js';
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
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
/** Presses "Choose this session" on the card with this title. */
const choose = (title: string) => {
  const card = screen.getByRole('heading', { name: title }).closest('li')!;
  fireEvent.click(within(card).getByRole('button', { name: 'Choose this session' }));
};
const openStrategy = async () => {
  await open('#/sample?tab=sessions');
  choose('Strategy call');
};
const goTo = (hash: string) => {
  window.location.hash = hash;
  fireEvent(window, new HashChangeEvent('hashchange'));
};
const currentStep = () =>
  within(screen.getByRole('list', { name: 'Booking steps' }))
    .getAllByRole('listitem')
    .find((item) => item.getAttribute('aria-current') === 'step')?.textContent;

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
    choose('Strategy call');
    fireEvent.click(day(0).getByRole('button', { name: '10:00' }));
    press('Book and pay');
    goTo('#/sample/product/brand');
    press('Buy and download');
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
    expect(booking().getByText('Choose a session to continue.')).toBeDefined();
  });
});

describe('Product selection', () => {
  it('starts on the first of the four published and follows the card pressed', async () => {
    await open();
    const cards = screen.getAllByRole('button', { name: /^Quick view:/ });
    expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual([
      'Quick view: Freelance Contract Kit',
      'Quick view: Content Planner',
      'Quick view: Brand Identity Workbook',
      'Quick view: Pitch Deck Template',
    ]);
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

describe('Product page', () => {
  it('is linked from the card title and the quick panel', async () => {
    await open();
    const href = '#/sample/product/contract';
    expect(screen.getByRole('link', { name: 'Freelance Contract Kit' }).getAttribute('href')).toBe(
      href,
    );
    expect(selected().getByRole('link', { name: 'View details' }).getAttribute('href')).toBe(href);
  });

  it('shows page 1, locked pages, the price and what you get', async () => {
    const fetchMock = renderApp(publicApi, '#/sample/product/brand');
    await screen.findByRole('heading', { level: 1, name: 'Brand Identity Workbook' });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const locked = within(screen.getByRole('list', { name: 'Locked pages' }));
    expect(locked.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Page 2 · locked until payment',
      'Page 3 · locked until payment',
      'Page 4 · locked until payment',
    ]);
    expect(screen.getByText('+ 32 more pages locked')).toBeDefined();
    expect(screen.getByText('₹1,199')).toBeDefined();
    expect(screen.getByText('The original file, untouched')).toBeDefined();
    expect(screen.getByRole('heading', { name: 'About this product' })).toBeDefined();
    expect(screen.getByText('SAMPLE')).toBeDefined();
    press('Buy and download');
    expect(screen.getByRole('status').textContent).toBe(NOTICE);
    expect(screen.getByRole('link', { name: 'All products' }).getAttribute('href')).toBe(
      '#/sample?tab=products',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('counts no pages for a file that is not measured in pages', async () => {
    renderApp(publicApi, '#/sample/product/pitch');
    expect(await screen.findByText('+ the rest of the file locked')).toBeDefined();
  });

  it.each([
    ['unpublished', 'invoice'],
    ['draft', 'email'],
  ])('does not show a %s product', async (_status, id) => {
    renderApp(publicApi, `#/sample/product/${id}`);
    await screen.findByRole('heading', { level: 1, name: 'Product not found' });
    expect(screen.queryByRole('button', { name: 'Buy and download' })).toBeNull();
  });

  it('says when there is no such product', async () => {
    renderApp(publicApi, '#/sample/product/nothing');
    await screen.findByRole('heading', { level: 1, name: 'Product not found' });
    expect(screen.getByRole('link', { name: 'All products' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Buy and download' })).toBeNull();
  });
});

describe('Session flow', () => {
  it('offers exactly the sessions the dashboard lists as active', async () => {
    await open('#/sample?tab=sessions');
    const titles = screen
      .getAllByRole('button', { name: 'Choose this session' })
      .map((button) => button.closest('li')!.querySelector('h3')!.textContent);
    expect(titles).toEqual(SESSION_TYPES.filter((type) => type.active).map((type) => type.title));
    expect(currentStep()).toBe('1 Choose a session');
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('moves to the times of the chosen session, and back to change it', async () => {
    await openStrategy();
    expect(currentStep()).toBe('2 Pick a time');
    expect(booking().getByText('Choose a time to continue.')).toBeDefined();
    expect(document.activeElement?.textContent).toBe('Strategy call');
    fireEvent.click(day(0).getByRole('button', { name: '10:00' }));

    press('Change session');
    expect(currentStep()).toBe('1 Choose a session');
    expect(document.activeElement?.getAttribute('aria-describedby')).toBe('session-strategy');
    choose('Portfolio review');
    expect(booking().getByRole('heading', { name: 'Portfolio review' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Book and pay' })).toBeNull();
    expect(screen.queryByRole('button', { pressed: true, name: '10:00' })).toBeNull();
  });

  it('takes different slots for each session', async () => {
    const taken = () =>
      [0, 1, 2].map((index) =>
        day(index)
          .getAllByRole<HTMLButtonElement>('button')
          .map((button) => button.disabled),
      );
    await openStrategy();
    expect(taken()).toEqual([
      [false, true, false, false],
      [false, false, true, false],
      [true, false, false, true],
    ]);
    press('Change session');
    choose('Portfolio review');
    expect(taken()).toEqual([
      [true, false, true, false],
      [false, false, false, true],
      [false, true, false, false],
    ]);
  });

  it('fills the booking panel, and only then offers to pay', async () => {
    await openStrategy();
    expect(screen.queryByRole('button', { name: 'Book and pay' })).toBeNull();

    const slot = day(1).getByRole('button', { name: '11:30' });
    fireEvent.click(slot);
    expect(slot.getAttribute('aria-pressed')).toBe('true');
    expect(currentStep()).toBe('3 Pay');
    const short = screen.getAllByRole('group')[1]!.getAttribute('aria-label')!;
    expect(booking().getByText(`${short} · 11:30 IST`)).toBeDefined();
    expect(booking().getByRole('heading', { name: 'Strategy call' })).toBeDefined();
    expect(booking().getByText('45 min')).toBeDefined();
    expect(booking().getByText('₹1,500')).toBeDefined();
    expect(booking().getByText(/held for 10 minutes/)).toBeDefined();
    fireEvent.click(booking().getByRole('button', { name: 'Book and pay' }));
    expect(booking().getByRole('status').textContent).toBe(NOTICE);

    fireEvent.click(day(0).getByRole('button', { name: '14:00' }));
    expect(slot.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it('keeps the choice across the other tab and a product page', async () => {
    await openStrategy();
    fireEvent.click(day(0).getByRole('button', { name: '17:00' }));
    fireEvent.click(tab('Digital products'));
    goTo('#/sample/product/contract');
    await screen.findByRole('heading', { level: 1, name: 'Freelance Contract Kit' });
    goTo('#/sample?tab=products');
    expect(tab('Digital products').getAttribute('aria-selected')).toBe('true');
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
