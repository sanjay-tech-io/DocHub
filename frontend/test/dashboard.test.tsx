import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { publicApi, renderApp } from './helpers.js';

const BASE = '#/sample/dashboard';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

/** Renders the app on a dashboard route and waits for the chunk. */
async function open(path = '') {
  const fetchMock = renderApp(publicApi, `${BASE}${path}`);
  // The first test also loads the lazy chunk, which is slow when every suite runs at once.
  await screen.findByRole('heading', { level: 1 }, { timeout: 5000 });
  return fetchMock;
}
function go(path: string) {
  window.location.hash = `${BASE}${path}`;
  fireEvent(window, new HashChangeEvent('hashchange'));
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const pressed = (name: string | RegExp) =>
  screen.getByRole('button', { name }).getAttribute('aria-pressed');
const heading = () => screen.getByRole('heading', { level: 1 }).textContent;
const rowsOf = (list: string) =>
  within(screen.getByRole('list', { name: list })).queryAllByRole('listitem');
const tableRows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
const tile = (label: string) => screen.getByText(label, { selector: 'p' }).parentElement!;

describe('Dashboard shell', () => {
  const nav = () => within(screen.getByRole('navigation', { name: 'Dashboard' }));
  const current = () =>
    nav()
      .getAllByRole('link')
      .filter((a) => a.getAttribute('aria-current') === 'page')
      .map((a) => a.textContent);

  it('marks the current screen, with no public header or footer', async () => {
    await open();
    expect(current()).toEqual(['Home']);
    for (const [path, name] of [
      ['/products', 'Products'],
      ['/bookings', 'Bookings'],
      ['/payments', 'Payments'],
      ['/store', 'Store settings'],
    ] as const) {
      go(path);
      expect(current()).toEqual([name]);
    }
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
    expect(screen.queryByRole('contentinfo')).toBeNull();
  });

  it('shows the sample badge and the storefront link on every screen', async () => {
    await open();
    for (const path of ['', '/products', '/products/new', '/bookings', '/payments', '/store']) {
      go(path);
      expect(screen.getByText('SAMPLE DATA')).toBeDefined();
    }
    go('');
    expect(screen.getByRole('link', { name: 'View storefront' }).getAttribute('href')).toBe(
      '#/sample',
    );
  });

  it('closes its menu on Escape and returns the focus', async () => {
    await open();
    const button = screen.getByRole('button', { name: 'Menu' });
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
  });

  it('is linked from the public nav and footer', () => {
    renderApp(publicApi);
    const links = screen.getAllByRole('link', { name: 'Creator dashboard' });
    expect(links.map((a) => a.getAttribute('href'))).toEqual([BASE, BASE]);
  });
});

describe('Home', () => {
  it('counts the checklist as steps are toggled', async () => {
    await open();
    const bar = () => screen.getByRole('progressbar').getAttribute('aria-valuenow');
    expect(screen.getByText('2 of 4 done')).toBeDefined();
    expect(bar()).toBe('2');
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark done' })[0]!);
    expect(screen.getByText('3 of 4 done')).toBeDefined();
    fireEvent.click(screen.getAllByRole('button', { name: 'Done' })[0]!);
    expect(screen.getByText('2 of 4 done')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Set hours' }).getAttribute('href')).toBe(
      `${BASE}/bookings?tab=availability`,
    );
  });

  it('copies nothing: the button only changes its label', async () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await open();
    press('Copy link');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeDefined();
    expect(writeText).not.toHaveBeenCalled();
  });
});

describe('Products', () => {
  it('filters by status, with a count on each filter', async () => {
    await open('/products');
    expect(pressed('Published (4)')).toBe('true');
    expect(rowsOf('Products')).toHaveLength(4);
    press('Unpublished (1)');
    expect(rowsOf('Products')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Invoice and Proposal Pack' })).toBeDefined();
    press('Draft (1)');
    expect(screen.getByText('Word · 10 templates · Preview generating')).toBeDefined();
  });
});

describe('New product wizard', () => {
  const preview = () => within(screen.getByRole('region', { name: 'Preview' }));

  it('moves between steps, moves the focus and keeps what was typed', async () => {
    await open('/products/new');
    expect(heading()).toBe('Tell us about your product');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Back' }).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'My kit' } });
    press('Save and continue');
    expect(heading()).toBe('Add your file');
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    press('Save and continue');
    expect(screen.getByText('Step 3 of 3 · Price and publish')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Save and continue' })).toBeNull();
    press('Back');
    press('Back');
    expect(screen.getByLabelText<HTMLInputElement>('Title').value).toBe('My kit');
  });

  it('updates the preview from the form', async () => {
    await open('/products/new');
    expect(screen.getByText('22/75')).toBeDefined();
    expect(screen.getByLabelText('Title').getAttribute('maxlength')).toBe('75');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Tax guide' } });
    expect(screen.getByText('9/75')).toBeDefined();
    expect(preview().getByRole('heading', { name: 'Tax guide' })).toBeDefined();
    press('Word');
    expect(preview().getByText('Word · add a file to see page count')).toBeDefined();
    press('Sand cover');
    expect(preview().getByText('COVER').parentElement!.dataset['cover']).toBe('sand');
    expect(preview().queryByText(/locked until payment/)).toBeNull();

    press('Save and continue');
    press('Use sample file');
    expect(screen.getByText('Freelance-Contract-Kit.pdf')).toBeDefined();
    expect(preview().getByText('PDF · 24 pages')).toBeDefined();
    expect(preview().getByText('PAGE 1 · VISIBLE')).toBeDefined();
    expect(preview().getAllByText(/locked until payment/)).toHaveLength(2);
    press('Remove');
    expect(preview().queryByText(/locked until payment/)).toBeNull();
  });

  it('moves the price by 50 and never below 49', async () => {
    await open('/products/new');
    press('Save and continue');
    press('Save and continue');
    press('Raise price by 50 rupees');
    expect(preview().getByText('₹849')).toBeDefined();
    for (let i = 0; i < 20; i++) press('Lower price by 50 rupees');
    expect(preview().getByText('₹49')).toBeDefined();
    const lower = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Lower price by 50 rupees',
    });
    expect(lower.disabled).toBe(true);
  });

  it('only says that nothing was saved or published', async () => {
    await open('/products/new');
    press('Save and continue');
    press('Save and continue');
    press('Save as draft');
    expect(screen.getByRole('status').textContent).toBe('This is a sample. Nothing was saved.');
    press('Publish product');
    expect(screen.getByRole('status').textContent).toBe('This is a sample. Nothing was published.');
    go('/products');
    expect(screen.getByRole('button', { name: 'Published (4)' })).toBeDefined();
  });
});

describe('Bookings', () => {
  const tab = (name: string) => screen.getByRole('tab', { name });

  it('has arrow-key tabs that are kept in the address', async () => {
    await open('/bookings');
    expect(tab('Bookings').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tab('Bookings'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tab('Sessions'));
    expect(window.location.hash).toBe(`${BASE}/bookings?tab=sessions`);
    fireEvent.keyDown(tab('Sessions'), { key: 'End' });
    expect(tab('Availability').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tab('Availability'), { key: 'ArrowRight' });
    expect(tab('Bookings').getAttribute('aria-selected')).toBe('true');
  });

  it('opens the tab named in the address and keeps the toggles across screens', async () => {
    await open('/bookings?tab=availability');
    expect(tab('Availability').getAttribute('aria-selected')).toBe('true');
    expect(screen.getAllByRole('button', { name: 'Open' })).toHaveLength(6);
    expect(screen.getByText('Not available')).toBeDefined();
    press('Closed');
    expect(screen.queryByText('Not available')).toBeNull();

    fireEvent.click(tab('Sessions'));
    expect(screen.getByRole('heading', { name: 'All sessions (3)' })).toBeDefined();
    press('Turn on');
    go('');
    go('/bookings?tab=sessions');
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
    fireEvent.click(tab('Availability'));
    expect(screen.getAllByRole('button', { name: 'Open' })).toHaveLength(7);
  });

  it('marks the refund of a cancelled booking', async () => {
    await open('/bookings');
    expect(rowsOf('Bookings')).toHaveLength(2);
    press('Cancelled (1)');
    expect(screen.getByText('Cancelled. A refund is due to the buyer.')).toBeDefined();
    press('Mark refunded');
    expect(screen.getByText('Refund marked as done.')).toBeDefined();
    expect(screen.getByText('Refunded')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Mark refunded' })).toBeNull();
  });
});

describe('Payments', () => {
  it('filters a real table', async () => {
    await open('/payments');
    expect(tableRows()).toHaveLength(8);
    for (const header of within(screen.getByRole('table')).getAllByRole('columnheader')) {
      expect(header.getAttribute('scope')).toBe('col');
    }
    for (const [name, count] of [
      ['Paid', 6],
      ['Refund due', 1],
      ['Refunded', 1],
      ['All', 8],
    ] as const) {
      press(name);
      expect(tableRows()).toHaveLength(count);
    }
  });

  it('clears the callout, the row and the tile when the refund is marked', async () => {
    await open('/payments');
    expect(tile('Refunds due').textContent).toContain('₹1,500');
    press('Mark refunded');
    expect(screen.queryByText('1 refund is due.')).toBeNull();
    expect(tile('Refunds due').textContent).toContain('₹0All clear');
    press('Refunded');
    expect(tableRows()).toHaveLength(2);
  });
});

describe('Shared refund state', () => {
  const badges = (text: string) => screen.queryAllByText(text, { selector: 'span' }).length;

  it.each(['/payments', '/bookings'])(
    'a refund marked on %s shows on every screen, until the dashboard is left',
    async (where) => {
      await open(where);
      if (where === '/bookings') press('Cancelled (1)');
      press('Mark refunded');

      go('');
      expect(badges('Refund due')).toBe(0);
      expect(badges('Refunded')).toBe(1);
      go('/payments');
      expect(screen.queryByRole('button', { name: 'Mark refunded' })).toBeNull();
      expect(tile('Refunds due').textContent).toContain('All clear');
      go('/bookings');
      press('Cancelled (1)');
      expect(screen.getByText('Refund marked as done.')).toBeDefined();

      window.location.hash = '#/sample';
      fireEvent(window, new HashChangeEvent('hashchange'));
      await screen.findByRole('heading', { level: 1, name: 'Sample Creator Studio' });
      go('/payments');
      expect(await screen.findByRole('button', { name: 'Mark refunded' })).toBeDefined();
    },
  );
});

describe('Store settings', () => {
  it('previews the form as it is typed, and saves nothing', async () => {
    await open('/store');
    const live = () => within(screen.getByRole('region', { name: 'LIVE PREVIEW' }));
    fireEvent.change(screen.getByLabelText('Store name'), { target: { value: 'asha designs' } });
    expect(live().getByText('asha designs')).toBeDefined();
    expect(live().getByText('A')).toBeDefined();
    fireEvent.change(screen.getByLabelText('Tagline'), { target: { value: 'Posters.' } });
    expect(live().getByText('Posters.')).toBeDefined();
    fireEvent.change(screen.getByLabelText('Your link'), { target: { value: 'asha' } });
    expect(live().getByText('docstore.example/asha')).toBeDefined();
    press('Teal avatar');
    expect(live().getByText('A').dataset['colour']).toBe('teal');
    press('Save changes');
    expect(screen.getByRole('status').textContent).toBe('This is a sample. Nothing was saved.');
  });
});

describe('No network and no storage', () => {
  it('never calls fetch or writes storage, on any screen or control', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const fetchMock = await open();
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark done' })[0]!);
    press('Copy link');
    go('/products');
    press('Draft (1)');
    go('/products/new');
    press('Save and continue');
    press('Use sample file');
    press('Save and continue');
    press('Publish product');
    go('/bookings');
    press('Cancelled (1)');
    press('Mark refunded');
    fireEvent.click(screen.getByRole('tab', { name: 'Sessions' }));
    press('Turn on');
    go('/payments');
    press('Paid');
    go('/store');
    press('Save changes');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(document.cookie).toBe('');
    setItem.mockRestore();
  });
});
