import { lazy, Suspense, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from './api.js';
import { Home } from './pages/Home.js';
import { DocumentView } from './pages/DocumentView.js';

// The seller area is only downloaded when someone opens it.
const Admin = lazy(() => import('./admin/Admin.js'));
const SessionsAdmin = lazy(() => import('./sessions/SessionsAdmin.js'));
const Sessions = lazy(() =>
  import('./sessions/Sessions.js').then((m) => ({ default: m.Sessions })),
);
const BookingPage = lazy(() =>
  import('./sessions/Sessions.js').then((m) => ({ default: m.BookingPage })),
);

function useHash(): string {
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

function Logo() {
  return (
    <a
      href="#/"
      className="flex items-center gap-2 font-serif text-xl font-semibold tracking-tight"
    >
      <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
        <rect x="5" y="3" width="20" height="26" rx="2" className="fill-cream" />
        <rect x="10" y="9" width="10" height="2" className="fill-teal" />
        <rect x="10" y="14" width="10" height="2" className="fill-teal" opacity="0.7" />
        <rect x="10" y="19" width="6" height="2" className="fill-orange" />
      </svg>
      DocStore
    </a>
  );
}

/**
 * A header link. The current page is marked with aria-current and a 2px orange underline that
 * slides in (transform and opacity only); on hover the underline shows faintly.
 */
function NavLink({
  href,
  current,
  children,
}: {
  href: string;
  current: boolean;
  children: string;
}) {
  return (
    <a
      href={href}
      {...(current ? { 'aria-current': 'page' as const } : {})}
      className={`group relative inline-flex h-10 items-center px-2 text-sm font-semibold transition-colors ${
        current ? 'text-on-band' : 'text-on-band-soft hover:text-on-band'
      }`}
    >
      {children}
      <span
        aria-hidden="true"
        className={`absolute inset-x-2 bottom-0 h-0.5 origin-left bg-accent transition duration-200 ${
          current
            ? 'scale-x-100 opacity-100'
            : 'scale-x-0 opacity-0 group-hover:scale-x-100 group-hover:opacity-30'
        }`}
      />
    </a>
  );
}

function Lazy({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          aria-label="Loading"
          className="animate-shimmer h-40 rounded-md bg-line/70"
        />
      }
    >
      {children}
    </Suspense>
  );
}

export function App() {
  const hash = useHash();
  const health = useQuery({ queryKey: ['health'], queryFn: ({ signal }) => fetchHealth(signal) });

  let status = 'Checking the API…';
  let dot = 'bg-on-band-soft';
  if (health.isSuccess) {
    status = 'API is up';
    dot = 'bg-success-bright';
  }
  if (health.isError) {
    status = 'API is unreachable';
    dot = 'bg-danger-bright';
  }

  // Home covers the catalogue and every document page; Seller covers sign-in and the dashboard.
  const onSeller = hash === '#/admin' || hash === '#/admin/sessions';
  const onSessions = hash === '#/sessions' || hash.startsWith('#/booking/');
  // Emailed links carry the order token after a second slash, in the fragment only.
  const booking = /^#\/booking\/([0-9a-f-]{36})(?:\/([A-Za-z0-9_-]{20,100}))?$/i.exec(hash);
  const documentId = /^#\/doc\/([0-9a-f-]{36})$/i.exec(hash)?.[1];
  let page = <Home />;
  if (documentId) page = <DocumentView id={documentId} />;
  if (hash === '#/sessions')
    page = (
      <Lazy>
        <Sessions />
      </Lazy>
    );
  if (booking?.[1]) {
    page = (
      <Lazy>
        <BookingPage orderId={booking[1]} {...(booking[2] ? { fragmentToken: booking[2] } : {})} />
      </Lazy>
    );
  }
  if (hash === '#/admin/sessions')
    page = (
      <Lazy>
        <SessionsAdmin />
      </Lazy>
    );
  if (hash === '#/admin') {
    page = (
      <Suspense
        fallback={
          <div
            role="status"
            aria-label="Loading"
            className="animate-shimmer h-40 rounded-md bg-line/70"
          />
        }
      >
        <Admin />
      </Suspense>
    );
  }

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-20 focus:rounded-sm focus:bg-ink focus:px-4 focus:py-2 focus:text-on-band"
      >
        Skip to content
      </a>
      <header className="bg-band text-on-band">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4">
          <Logo />
          <nav aria-label="Main" className="flex items-center gap-2">
            <NavLink href="#/" current={!onSeller && !onSessions}>
              Home
            </NavLink>
            <NavLink href="#/sessions" current={onSessions}>
              Sessions
            </NavLink>
            <NavLink href="#/admin" current={onSeller}>
              Seller
            </NavLink>
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 outline-none">
        {page}
      </main>
      <footer className="mt-16 bg-band text-on-band">
        <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-8 text-sm text-on-band-soft sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Logo />
            <p className="mt-2 max-w-sm">
              Previews show only the first page of each document. The full file is delivered after
              payment.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:items-end">
            <a href="#/admin" className="font-semibold text-on-band underline hover:text-accent">
              Seller sign in
            </a>
            <p role="status" className="flex items-center gap-2">
              <span aria-hidden="true" className={`size-2 ${dot}`} />
              {status}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
