import { lazy, Suspense, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from './api.js';
import { Catalog } from './pages/Catalog.js';
import { DocumentView } from './pages/DocumentView.js';

// The admin area is only downloaded when someone opens it.
const Admin = lazy(() => import('./admin/Admin.js'));

function useHash(): string {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = () => {
      setHash(window.location.hash);
    };
    window.addEventListener('hashchange', onChange);
    return () => {
      window.removeEventListener('hashchange', onChange);
    };
  }, []);
  return hash;
}

export function App() {
  const hash = useHash();
  const health = useQuery({ queryKey: ['health'], queryFn: ({ signal }) => fetchHealth(signal) });

  let status = 'Checking the API…';
  if (health.isSuccess) status = 'API is up';
  if (health.isError) status = 'API is unreachable';

  const documentId = /^#\/doc\/([0-9a-f-]{36})$/i.exec(hash)?.[1];
  let page = <Catalog />;
  if (documentId) page = <DocumentView id={documentId} />;
  if (hash === '#/admin') {
    page = (
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Admin />
      </Suspense>
    );
  }

  return (
    <div className="mx-auto max-w-4xl p-6">
      <header className="mb-6 flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">
          <a href="#/">DocStore</a>
        </h1>
        <nav>
          <a href="#/admin" className="text-sm underline">
            Seller
          </a>
        </nav>
      </header>
      <main>{page}</main>
      <footer className="mt-10 text-sm text-gray-500">
        <p role="status">{status}</p>
      </footer>
    </div>
  );
}
