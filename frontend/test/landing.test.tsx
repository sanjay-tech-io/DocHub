import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { publicApi, renderApp } from './helpers.js';

let scrolled: { id: string; behavior: ScrollBehavior | undefined }[];

beforeEach(() => {
  scrolled = [];
  // jsdom implements neither of these.
  Element.prototype.scrollIntoView = function (this: Element, options) {
    scrolled.push({ id: this.id, behavior: (options as ScrollIntoViewOptions).behavior });
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

const nav = () => within(screen.getByRole('navigation', { name: 'Main' }));

describe('Landing page', () => {
  it('has the hero, the three sections and the closing call to action', () => {
    renderApp(publicApi);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Sell your know-how. Keep your calendar full.',
      }),
    ).toBeDefined();
    for (const name of [
      'One flow, two sides.',
      'Show the first page. Lock the rest.',
      'Open a slot. Get booked. Get paid.',
      'Ready to open your store?',
    ]) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeDefined();
    }
    for (const link of screen.getAllByRole('link', { name: 'Start selling' })) {
      expect(link.getAttribute('href')).toBe('#/start');
    }
    expect(screen.getByRole('link', { name: 'See a sample storefront' }).getAttribute('href')).toBe(
      '#/sample',
    );
  });

  it('calls no backend, and its pictured booking card cannot be operated', () => {
    const fetchMock = renderApp(publicApi);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Book|10:00/ })).toBeNull();
  });

  it('links to the old catalogue from the footer, but not to the booking page', () => {
    renderApp(publicApi);
    const footer = within(screen.getByRole('contentinfo'));
    expect(footer.getByRole('link', { name: 'Browse documents' }).getAttribute('href')).toBe(
      '#/browse',
    );
    expect(footer.queryByRole('link', { name: 'Book a session' })).toBeNull();
    expect(footer.getByText(`© ${new Date().getFullYear()} DocStore`)).toBeDefined();
  });

  it('offers the booking page in the footer of the single-seller pages', async () => {
    renderApp(publicApi, '#/browse');
    const footer = within(screen.getByRole('contentinfo'));
    expect(footer.getByRole('link', { name: 'Book a session' }).getAttribute('href')).toBe(
      '#/sessions',
    );
    expect(await footer.findByText('API is up')).toBeDefined();
  });
});

describe('Section links', () => {
  it('scroll in place on the landing page and move focus to the heading', () => {
    renderApp(publicApi);
    fireEvent.click(nav().getByRole('button', { name: 'Features' }));
    expect(scrolled).toEqual([{ id: 'digital-products', behavior: 'smooth' }]);
    expect(document.activeElement?.textContent).toBe('Show the first page. Lock the rest.');
    expect(window.location.hash).toBe('');
  });

  it('go to the landing page first from another page, then scroll', async () => {
    renderApp(publicApi, '#/start');
    await screen.findByRole('heading', { name: 'Creator accounts are coming soon' });
    fireEvent.click(nav().getByRole('button', { name: 'How it works' }));
    await waitFor(() => {
      expect(scrolled).toEqual([{ id: 'how-it-works', behavior: 'smooth' }]);
    });
    expect(window.location.hash).toBe('#/');
  });

  it('take Features from another page to the digital products section', async () => {
    renderApp(publicApi, '#/start');
    await screen.findByRole('heading', { name: 'Creator accounts are coming soon' });
    fireEvent.click(nav().getByRole('button', { name: 'Features' }));
    await waitFor(() => {
      expect(scrolled).toEqual([{ id: 'digital-products', behavior: 'smooth' }]);
    });
    expect(window.location.hash).toBe('#/');
  });

  it('jump without animation when reduced motion is asked for', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    renderApp(publicApi);
    fireEvent.click(nav().getByRole('button', { name: 'Features' }));
    expect(scrolled).toEqual([{ id: 'digital-products', behavior: 'instant' }]);
  });
});

describe('Mobile menu', () => {
  it('opens and closes, and Escape returns focus to the button', () => {
    renderApp(publicApi);
    const button = nav().getByRole('button', { name: 'Menu' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    nav().getByRole('link', { name: 'Home' }).focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
  });
});

describe('Coming soon page', () => {
  it('collects nothing and shows no address when none is configured', async () => {
    vi.stubEnv('VITE_CONTACT_EMAIL', undefined);
    const fetchMock = renderApp(publicApi, '#/start');
    await screen.findByRole('heading', { level: 1, name: 'Creator accounts are coming soon' });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText(/Questions\?/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to the home page' }).getAttribute('href')).toBe(
      '#/',
    );
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('shows the contact address when it is configured', async () => {
    vi.stubEnv('VITE_CONTACT_EMAIL', 'hello@example.com');
    renderApp(publicApi, '#/start');
    const link = await screen.findByRole('link', { name: 'hello@example.com' });
    expect(link.getAttribute('href')).toBe('mailto:hello@example.com');
    vi.unstubAllEnvs();
  });
});
