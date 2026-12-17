import { lazy, Suspense, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from './api.js';
import { Home } from './pages/Home.js';
import { DocumentView } from './pages/DocumentView.js';

// The seller area is only downloaded when someone opens it.
const Admin = lazy(() => import('./admin/Admin.js'));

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
    <a href="#/" className="flex items-center gap-2 text-xl font-extrabold tracking-tight">
      <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
        <rect x="5" y="3" width="20" height="26" rx="4" fill="#0f766e" />
        <rect x="10" y="9" width="10" height="2.500" rx="1.250" fill="#fff" />
        <rect x="10" y="14" width="10" height="2.500" rx="1.250" fill="#fff" opacity="0.7" />
        <rect x="10" y="19" width="6" height="2.500" rx="1.250" fill="#f59e0b" />
      </svg>
      DocStore
    </a>
  );
}

export function App() {
  const hash = useHash();
  const health = useQuery({ queryKey: ['health'], queryFn: ({ signal }) => fetchHealth(signal) });

  let status = 'Checking the API…';
  let dot = 'bg-gold';
  if (health.isSuccess) {
    status = 'API is up';
    dot = 'bg-brand';
  }
  if (health.isError) {
    status = 'API is unreachable';
    dot = 'bg-danger';
  }

  const documentId = /^#\/doc\/([0-9a-f-]{36})$/i.exec(hash)?.[1];
  let page = <Home />;
  if (documentId) page = <DocumentView id={documentId} />;
  if (hash === '#/admin') {
    page = (
      <Suspense
        fallback={
          <div
            role="status"
            aria-label="Loading"
            className="animate-shimmer h-40 rounded-2xl bg-line/70"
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
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-20 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>
      <header className="border-b border-line bg-paper/90">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
          <Logo />
          <a
            href="#/admin"
            className="rounded-full px-3 py-1.5 text-sm font-semibold text-ink-soft transition hover:bg-brand-soft hover:text-brand-dark"
          >
            Seller
          </a>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 outline-none">
        {page}
      </main>
      <footer className="mt-12 border-t border-line bg-card">
        <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-8 text-sm text-ink-soft sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Logo />
            <p className="mt-2 max-w-sm">
              Previews show only the first page of each document. The full file is delivered after
              payment.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:items-end">
            <a href="#/admin" className="font-semibold text-brand-dark underline">
              Seller sign in
            </a>
            <p role="status" className="flex items-center gap-2">
              <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />
              {status}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
