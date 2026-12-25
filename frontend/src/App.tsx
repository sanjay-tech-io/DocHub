import { lazy, Suspense } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { ServerWake } from './components/ServerWake.js';
import { SiteFooter } from './components/SiteFooter.js';
import { TopNav } from './components/TopNav.js';
import { Landing } from './pages/Landing.js';
import { isHomeRoute, routeOf, useHash } from './router.js';

// Only the landing page is in the first download. Every other page is fetched when opened.
const SampleStorefront = lazy(() => import('./sample/SampleStorefront.js'));
const Dashboard = lazy(() => import('./sample/dashboard/DashboardApp.js'));
const ComingSoon = lazy(() => import('./pages/ComingSoon.js'));
const Home = lazy(() => import('./pages/Home.js').then((m) => ({ default: m.Home })));
const DocumentView = lazy(() =>
  import('./pages/DocumentView.js').then((m) => ({ default: m.DocumentView })),
);
const Admin = lazy(() => import('./admin/Admin.js'));
const SessionsAdmin = lazy(() => import('./sessions/SessionsAdmin.js'));
const Sessions = lazy(() =>
  import('./sessions/Sessions.js').then((m) => ({ default: m.Sessions })),
);
const BookingPage = lazy(() =>
  import('./sessions/Sessions.js').then((m) => ({ default: m.BookingPage })),
);

const loading = (
  <div role="status" aria-label="Loading" className="animate-shimmer h-40 rounded-md bg-line" />
);

/** The pages of the single-seller shop, or null when the address is not one of them. */
function storePage(route: string) {
  // Emailed links carry the order token after a second slash, in the fragment only.
  const booking = /^#\/booking\/([0-9a-f-]{36})(?:\/([A-Za-z0-9_-]{20,100}))?$/i.exec(route);
  const documentId = /^#\/doc\/([0-9a-f-]{36})$/i.exec(route)?.[1];
  if (route === '#/browse') return <Home />;
  if (documentId) return <DocumentView id={documentId} />;
  if (route === '#/sessions') return <Sessions />;
  if (booking?.[1]) {
    return (
      <BookingPage orderId={booking[1]} {...(booking[2] ? { fragmentToken: booking[2] } : {})} />
    );
  }
  if (route === '#/admin') return <Admin />;
  if (route === '#/admin/sessions') return <SessionsAdmin />;
  return null;
}

export function App() {
  const route = routeOf(useHash());
  // The sample creator dashboard brings its own frame: no public header or footer.
  const dashboard = route === '#/sample/dashboard' || route.startsWith('#/sample/dashboard/');
  const store = isHomeRoute(route) ? null : storePage(route);
  const sample = route === '#/sample' || route.startsWith('#/sample/product/');

  let page = <Landing />;
  if (sample) page = <SampleStorefront route={route} />;
  if (route === '#/start') page = <ComingSoon />;
  if (store) {
    page = (
      <div className="mx-auto w-full max-w-5xl px-4">
        <ServerWake>{store}</ServerWake>
      </div>
    );
  }

  const skipLink = (
    <a
      href="#main"
      onClick={(event) => {
        event.preventDefault();
        document.getElementById('main')?.focus();
      }}
      className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-20 focus:rounded-sm focus:bg-teal focus:px-4 focus:py-2 focus:text-cream"
    >
      Skip to content
    </a>
  );

  if (dashboard) {
    return (
      <>
        {skipLink}
        <ErrorBoundary resetKey={route}>
          <Suspense fallback={loading}>
            <Dashboard route={route} />
          </Suspense>
        </ErrorBoundary>
      </>
    );
  }

  return (
    <div className="flex min-h-screen flex-col">
      {skipLink}
      <TopNav route={route} />
      <main id="main" tabIndex={-1} className="w-full flex-1 outline-none">
        <ErrorBoundary resetKey={route}>
          <Suspense fallback={loading}>{page}</Suspense>
        </ErrorBoundary>
      </main>
      {/* The sample storefront brings its own footer, as a creator's store would. */}
      {!sample && <SiteFooter store={store !== null} />}
    </div>
  );
}
