import { useEffect, useState } from 'react';

/** The part of the address that picks the page: the hash without its `?query`. */
export const routeOf = (hash: string): string => hash.split('?')[0] ?? '';

export const queryOf = (hash: string): URLSearchParams =>
  new URLSearchParams(hash.split('?')[1] ?? '');

export function useHash(): string {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = () => {
      setHash(window.location.hash);
      // A new page starts at the top, as it would with a normal link.
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => {
      window.removeEventListener('hashchange', onChange);
    };
  }, []);
  return hash;
}

export const isHomeRoute = (route: string): boolean => route === '' || route === '#/';

let pending: string | null = null;

function reveal(id: string) {
  const section = document.getElementById(id);
  if (!section) return;
  const reduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  section.scrollIntoView({ behavior: reduced ? 'instant' : 'smooth' });
  // Keyboard and screen reader users continue from the section they asked for.
  section.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
}

/**
 * `href="#section"` would replace the route in a hash router, so in-page links call this instead.
 * From another page it goes home first; the landing page then calls `revealPendingSection`.
 */
export function goToSection(id: string) {
  if (isHomeRoute(routeOf(window.location.hash))) {
    reveal(id);
    return;
  }
  pending = id;
  window.location.hash = '#/';
}

export function revealPendingSection() {
  if (!pending) return;
  const id = pending;
  pending = null;
  reveal(id);
}
