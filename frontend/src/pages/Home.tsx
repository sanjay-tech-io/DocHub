import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { fetchDocuments } from '../api.js';
import { matchesSearch } from '../format.js';
import { HeroArt, SearchIcon, WarningIcon } from '../icons.js';
import { CardSkeleton, DocumentCard } from './DocumentCard.js';

const STEPS = [
  {
    title: 'Preview',
    text: 'Every document shows its first page, so you can see exactly what you are paying for.',
  },
  {
    title: 'Pay',
    text: 'Pay once through Razorpay. There is no account to create.',
  },
  {
    title: 'Download',
    text: 'Get the original file, exactly as the seller made it, the moment your payment clears.',
  },
];

export function Home() {
  const [search, setSearch] = useState('');
  const query = useInfiniteQuery({
    queryKey: ['documents'],
    queryFn: ({ signal, pageParam }) => fetchDocuments(signal, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 30_000,
  });

  const all = query.data?.pages.flatMap((page) => page.items) ?? [];
  const term = search.trim();
  // Search runs in the browser over the pages loaded so far (see docs/DECISIONS.md).
  const shown = term
    ? all.filter((item) => matchesSearch(term, item.title, item.description))
    : all;

  return (
    <>
      {/* The teal band runs edge to edge: the shadow and clip-path paint it without changing the layout. */}
      <section className="grid items-center gap-8 bg-band py-8 text-on-band shadow-[0_0_0_100vmax_var(--color-band)] [clip-path:inset(0_-100vmax)] sm:py-16 md:grid-cols-[1.2fr_1fr]">
        <div className="animate-fade-up">
          <p className="text-xs font-semibold uppercase tracking-widest text-accent">
            Documents, templates and files
          </p>
          <h1 className="mt-2 text-3xl font-semibold leading-tight tracking-tight text-on-band sm:text-4xl">
            See the first page.{' '}
            <span className="underline decoration-accent decoration-2 underline-offset-8">
              Pay once.
            </span>{' '}
            Download the original.
          </h1>
          <p className="mt-4 max-w-xl text-base text-on-band-soft sm:text-lg">
            Browse guides, reports, spreadsheets and design files from the seller. Look at the first
            page of each one before you decide, then buy and download the full, unchanged file.
          </p>
          <form
            role="search"
            className="mt-6 flex h-12 max-w-xl items-center gap-2 rounded-sm border border-band-line bg-card pl-4 pr-1 text-ink transition-colors focus-within:border-accent"
            onSubmit={(event) => {
              event.preventDefault();
              document.getElementById('documents')?.scrollIntoView({ behavior: 'smooth' });
            }}
          >
            <SearchIcon className="shrink-0 text-ink-soft" />
            <label htmlFor="search" className="sr-only">
              Search documents
            </label>
            <input
              id="search"
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
              }}
              placeholder="Search by title or description"
              autoComplete="off"
              className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-soft focus-visible:outline-none"
            />
            <button type="submit" className="btn btn-primary">
              Search
            </button>
          </form>
        </div>
        <div className="hidden justify-center sm:flex" aria-hidden="false">
          <HeroArt />
        </div>
      </section>

      <section aria-labelledby="how-heading" className="py-8">
        <h2 id="how-heading" className="text-2xl font-semibold">
          How it works
        </h2>
        <ol className="mt-6 divide-y divide-line border-y border-line sm:grid sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {STEPS.map((step, index) => (
            <li
              key={step.title}
              className="flex gap-4 py-6 sm:block sm:px-6 sm:first:pl-0 sm:last:pr-0"
            >
              <span aria-hidden="true" className="font-serif text-2xl font-semibold text-ink">
                {index + 1}
              </span>
              <div>
                <h3 className="text-lg font-semibold sm:mt-2">{step.title}</h3>
                <p className="mt-2 text-ink-soft">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section id="documents" aria-labelledby="documents-heading" className="scroll-mt-8 py-8">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="documents-heading" className="text-2xl font-semibold">
            {term ? `Results for “${term}”` : 'Browse documents'}
          </h2>
          {query.isSuccess && all.length > 0 && (
            <p className="text-sm text-ink-soft" role="status">
              {term ? `${shown.length} of ${all.length}` : `${all.length} available`}
            </p>
          )}
        </div>

        <div className="mt-6">
          {query.isPending && (
            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading documents">
              {Array.from({ length: 6 }, (_, index) => (
                <CardSkeleton key={index} />
              ))}
            </ul>
          )}

          {query.isError && (
            <div
              role="alert"
              className="flex flex-col items-start gap-4 rounded-md border border-danger/40 bg-danger-soft p-6"
            >
              <p className="flex items-center gap-2 font-semibold text-danger">
                <WarningIcon /> The documents could not be loaded.
              </p>
              <p className="text-ink-soft">Check your connection and try again.</p>
              <button
                type="button"
                onClick={() => void query.refetch()}
                className="btn border-ink bg-ink text-on-band hover:bg-ink-soft"
              >
                Try again
              </button>
            </div>
          )}

          {query.isSuccess && all.length === 0 && (
            <div className="rounded-md border border-dashed border-line bg-card p-8 text-center">
              <p className="text-lg font-semibold">Nothing here yet</p>
              <p className="mt-1 text-ink-soft">
                No documents have been published. Please check back soon.
              </p>
            </div>
          )}

          {query.isSuccess && all.length > 0 && shown.length === 0 && (
            <div className="rounded-md border border-dashed border-line bg-card p-8 text-center">
              <p className="text-lg font-semibold">No documents match “{term}”</p>
              <p className="mt-1 text-ink-soft">Try fewer or different words.</p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                }}
                className="btn btn-secondary mt-4"
              >
                Clear search
              </button>
            </div>
          )}

          {shown.length > 0 && (
            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-label="Documents">
              {shown.map((item, index) => (
                <DocumentCard key={item.id} item={item} index={index} />
              ))}
            </ul>
          )}

          {query.hasNextPage && (
            <div className="mt-8 text-center">
              {term && (
                <p className="mb-2 text-sm text-ink-soft">
                  Search covers the documents loaded so far.
                </p>
              )}
              <button
                type="button"
                disabled={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
                className="btn btn-secondary"
              >
                {query.isFetchingNextPage ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
