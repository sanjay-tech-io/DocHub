import type { ReactNode } from 'react';
import { Logo } from '../../components/Logo.js';
import { useMenu } from '../../components/useMenu.js';
import { STORE } from './sampleDashboard.js';

const BASE = '#/sample/dashboard';
const NAV = [
  { href: BASE, label: 'Home' },
  { href: `${BASE}/products`, label: 'Products' },
  { href: `${BASE}/bookings`, label: 'Bookings' },
  { href: `${BASE}/payments`, label: 'Payments' },
  { href: `${BASE}/store`, label: 'Store settings' },
];

/** The frame of every dashboard screen: a sidebar from 900px, a top bar with a menu below. */
export function DashboardShell({ route, children }: { route: string; children: ReactNode }) {
  const { open, toggle, close, flip } = useMenu();

  return (
    <div className="flex min-h-screen flex-col min-[900px]:grid min-[900px]:grid-cols-[248px_minmax(0,1fr)]">
      <header className="on-teal bg-teal p-4 text-cream">
        <div className="flex items-center justify-between gap-3">
          <Logo onTeal />
          <button
            ref={toggle}
            type="button"
            aria-expanded={open}
            aria-controls="dashboard-menu"
            onClick={flip}
            className="btn border-cream text-cream min-[900px]:hidden"
          >
            Menu
          </button>
        </div>
        <div
          id="dashboard-menu"
          className={`${open ? 'flex' : 'hidden'} flex-col gap-6 pt-6 min-[900px]:sticky min-[900px]:top-4 min-[900px]:flex`}
        >
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex size-10 shrink-0 items-center justify-center rounded-md bg-orange font-serif text-xl font-bold text-teal"
            >
              S
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold">{STORE.name}</p>
              <p className="text-xs text-cream-muted">Sample account</p>
            </div>
          </div>
          <nav aria-label="Dashboard">
            <ul className="flex flex-col gap-1">
              {NAV.map((item) => {
                // Unknown addresses show Home, so they mark it too.
                const current =
                  item.href === BASE
                    ? !NAV.some((other) => other.href !== BASE && route.startsWith(other.href))
                    : route.startsWith(item.href);
                return (
                  <li key={item.href}>
                    <a
                      href={item.href}
                      onClick={close}
                      {...(current ? { 'aria-current': 'page' as const } : {})}
                      className={`flex min-h-11 items-center gap-3 rounded-sm px-3 text-sm font-bold ${current ? 'bg-cream text-teal' : 'text-cream'}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`size-2 shrink-0 ${current ? 'bg-orange' : 'bg-cream-muted'}`}
                      />
                      {item.label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>
          <a
            href={`${BASE}/payments`}
            onClick={close}
            className="block rounded-md bg-orange p-4 text-teal"
          >
            <span className="block font-serif text-lg leading-tight font-bold">
              Finish KYC to get paid
            </span>
            <span className="mt-1 block text-sm">Complete KYC to receive payouts.</span>
          </a>
        </div>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="flex min-w-0 flex-col gap-6 px-5 py-6 outline-none min-[900px]:px-10 min-[900px]:py-8"
      >
        {children}
      </main>
    </div>
  );
}
