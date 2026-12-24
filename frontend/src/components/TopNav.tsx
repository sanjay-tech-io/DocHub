import type { ReactNode } from 'react';
import { goToSection, isHomeRoute } from '../router.js';
import { Logo } from './Logo.js';
import { useMenu } from './useMenu.js';

// "Features" starts at digital products; the sessions section follows it.
// Pricing is added once the platform fee is decided.
const SECTIONS = [
  { id: 'digital-products', label: 'Features' },
  { id: 'how-it-works', label: 'How it works' },
];

const item =
  'relative inline-flex min-h-11 items-center px-2 text-sm whitespace-nowrap lg:px-1.5 xl:px-2.5';

/** The current page is marked with aria-current and an orange underline. */
function PageLink({
  href,
  current,
  onClick,
  quiet = false,
  children,
}: {
  href: string;
  current: boolean;
  onClick: () => void;
  /** A lighter weight, for links that are not meant for most visitors. */
  quiet?: boolean;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      onClick={onClick}
      {...(current ? { 'aria-current': 'page' as const } : {})}
      className={`${item} ${quiet ? 'font-medium' : 'font-bold'} ${current ? 'text-teal' : 'text-muted hover:text-teal'}`}
    >
      {children}
      {current && (
        <span aria-hidden="true" className="absolute inset-x-2 bottom-1 h-[3px] bg-orange" />
      )}
    </a>
  );
}

export function TopNav({ route }: { route: string }) {
  const { open, toggle, close, flip } = useMenu();

  return (
    <header className="border-b-2 border-teal bg-cream">
      <nav
        aria-label="Main"
        className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-x-3 px-5 py-2 lg:px-8"
      >
        <Logo />
        <button
          ref={toggle}
          type="button"
          aria-expanded={open}
          aria-controls="main-menu"
          onClick={flip}
          className="btn btn-secondary lg:hidden"
        >
          Menu
        </button>
        <ul
          id="main-menu"
          className={`${open ? 'flex' : 'hidden'} w-full flex-col items-start gap-1 py-2 lg:flex lg:w-auto lg:flex-row lg:items-center lg:gap-0 lg:py-0`}
        >
          <li>
            <PageLink href="#/" current={isHomeRoute(route)} onClick={close}>
              Home
            </PageLink>
          </li>
          {SECTIONS.map((section) => (
            <li key={section.id}>
              <button
                type="button"
                onClick={() => {
                  close();
                  goToSection(section.id);
                }}
                className={`${item} cursor-pointer font-bold text-muted hover:text-teal`}
              >
                {section.label}
              </button>
            </li>
          ))}
          <li>
            <PageLink href="#/sample/dashboard" current={false} onClick={close}>
              Creator dashboard
            </PageLink>
          </li>
          <li>
            <PageLink
              href="#/admin"
              current={route === '#/admin' || route === '#/admin/sessions'}
              onClick={close}
              quiet
            >
              Admin sign in
            </PageLink>
          </li>
          <li className="lg:ml-2">
            <a
              href="#/sample"
              onClick={close}
              {...(route === '#/sample' ? { 'aria-current': 'page' as const } : {})}
              className={`btn btn-teal whitespace-nowrap lg:px-3 xl:px-4 ${route === '#/sample' ? 'underline decoration-orange decoration-[3px] underline-offset-8' : ''}`}
            >
              Sample storefront
            </a>
          </li>
        </ul>
      </nav>
    </header>
  );
}
