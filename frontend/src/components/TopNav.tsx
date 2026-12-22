import { useEffect, useRef, useState, type ReactNode } from 'react';
import { goToSection, isHomeRoute } from '../router.js';
import { Logo } from './Logo.js';

const SECTIONS = [
  { id: 'digital-products', label: 'Digital products' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'how-it-works', label: 'How it works' },
];

const item =
  'relative inline-flex min-h-11 items-center px-2 text-sm font-bold whitespace-nowrap md:px-1 lg:px-2.5';

/** The current page is marked with aria-current and an orange underline. */
function PageLink({
  href,
  current,
  onClick,
  children,
}: {
  href: string;
  current: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      onClick={onClick}
      {...(current ? { 'aria-current': 'page' as const } : {})}
      className={`${item} ${current ? 'text-teal' : 'text-muted hover:text-teal'}`}
    >
      {children}
      {current && (
        <span aria-hidden="true" className="absolute inset-x-2 bottom-1 h-[3px] bg-orange" />
      )}
    </a>
  );
}

export function TopNav({ route }: { route: string }) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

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
          onClick={() => {
            setOpen((value) => !value);
          }}
          className="btn btn-secondary md:hidden"
        >
          Menu
        </button>
        <ul
          id="main-menu"
          className={`${open ? 'flex' : 'hidden'} w-full flex-col items-start gap-1 py-2 md:flex md:w-auto md:flex-row md:items-center md:gap-0 md:py-0`}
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
                className={`${item} cursor-pointer text-muted hover:text-teal`}
              >
                {section.label}
              </button>
            </li>
          ))}
          <li>
            <PageLink
              href="#/admin"
              current={route === '#/admin' || route === '#/admin/sessions'}
              onClick={close}
            >
              Sign in
            </PageLink>
          </li>
          <li className="md:ml-2">
            <a
              href="#/sample"
              onClick={close}
              {...(route === '#/sample' ? { 'aria-current': 'page' as const } : {})}
              className={`btn btn-teal whitespace-nowrap md:px-3 lg:px-4 ${route === '#/sample' ? 'underline decoration-orange decoration-[3px] underline-offset-8' : ''}`}
            >
              Sample storefront
            </a>
          </li>
        </ul>
      </nav>
    </header>
  );
}
