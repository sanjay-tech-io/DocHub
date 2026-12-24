import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from '../api.js';
import { Logo } from './Logo.js';

const link = 'inline-flex min-h-11 items-center font-bold text-cream underline';

/** Asks the API whether it is up. Only mounted on the single-seller pages. */
function ApiStatus() {
  const health = useQuery({ queryKey: ['health'], queryFn: ({ signal }) => fetchHealth(signal) });
  const [status, dot] = health.isSuccess
    ? ['API is up', 'bg-cream']
    : health.isError
      ? ['API is unreachable', 'bg-orange']
      : ['Checking the API…', 'bg-cream-muted'];
  return (
    <p role="status" className="flex items-center gap-2">
      <span aria-hidden="true" className={`size-2 ${dot}`} />
      {status}
    </p>
  );
}

/** `store` is the footer of the single-seller pages: booking link and API status too. */
export function SiteFooter({ store }: { store: boolean }) {
  return (
    <footer className={`on-teal bg-teal text-cream-muted ${store ? 'mt-16' : ''}`}>
      <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-5 py-10 text-sm md:px-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <Logo onTeal />
          {/* TODO: real Terms, Privacy, Refunds and Contact pages are required before launch. */}
          <ul className="flex flex-wrap gap-x-5">
            {['Terms', 'Privacy', 'Refunds', 'Contact'].map((label) => (
              <li key={label}>
                <a href="#/" className={link}>
                  {label}
                </a>
              </li>
            ))}
            {/* TODO: "Browse documents" belongs to the old single-seller catalogue; remove it. */}
            <li>
              <a href="#/browse" className={link}>
                Browse documents
              </a>
            </li>
            <li>
              <a href="#/sample/dashboard" className={link}>
                Creator dashboard
              </a>
            </li>
            {store && (
              <li>
                <a href="#/sessions" className={link}>
                  Book a session
                </a>
              </li>
            )}
          </ul>
        </div>
        {store && (
          <div className="flex flex-col gap-2 md:flex-row md:justify-between">
            <p>
              Previews show only the first page of each document. The full file is delivered after
              payment.
            </p>
            <ApiStatus />
          </div>
        )}
        <p>© {new Date().getFullYear()} DocStore</p>
      </div>
    </footer>
  );
}
