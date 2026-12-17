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
      <section className="grid items-center gap-8 py-8 sm:py-12 md:grid-cols-[1.2fr_1fr]">
        <div className="animate-fade-up">
          <p className="text-sm font-semibold uppercase tracking-wide text-brand">
            Documents, templates and files
          </p>
          <h1 className="mt-3 text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">
            See the first page. <span className="text-brand">Pay once.</span> Download the original.
          </h1>
          <p className="mt-4 max-w-xl text-lg text-ink-soft">
            Browse guides, reports, spreadsheets and design files from the seller. Look at the first
            page of each one before you decide, then buy and download the full, unchanged file.
          </p>
          <form
            role="search"
            className="mt-6 flex max-w-xl items-center gap-2 rounded-full border border-line bg-card px-4 py-2 shadow-sm transition focus-within:border-brand focus-within:shadow-md"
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
              className="min-w-0 flex-1 bg-transparent py-1 text-base outline-none placeholder:text-ink-soft/70 focus-visible:outline-none"
            />
            <button
              type="submit"
              className="rounded-full bg-brand px-4 py-1.5 text-sm font-semibold text-white transition hover:bg-brand-dark active:scale-95"
            >
              Search
            </button>
          </form>
        </div>
        <div className="hidden justify-center sm:flex">
          <HeroArt />
        </div>
      </section>

      <section aria-labelledby="how-heading" className="py-8">
        <h2 id="how-heading" className="text-2xl font-bold">
          How it works
        </h2>
        <ol className="mt-5 grid gap-4 sm:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="rounded-2xl border border-line bg-card p-5 shadow-sm">
              <span
                aria-hidden="true"
                className="flex size-9 items-center justify-center rounded-full bg-brand text-sm font-bold text-white"
              >
                {index + 1}
              </span>
              <h3 className="mt-3 text-lg font-semibold">{step.title}</h3>
              <p className="mt-1 text-ink-soft">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="documents" aria-labelledby="documents-heading" className="scroll-mt-6 py-8">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="documents-heading" className="text-2xl font-bold">
            {term ? `Results for “${term}”` : 'Browse documents'}
          </h2>
          {query.isSuccess && all.length > 0 && (
            <p className="text-sm text-ink-soft" role="status">
              {term ? `${shown.length} of ${all.length}` : `${all.length} available`}
            </p>
          )}
        </div>

        <div className="mt-5">
          {query.isPending && (
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading documents">
              {Array.from({ length: 6 }, (_, index) => (
                <CardSkeleton key={index} />
              ))}
            </ul>
          )}

          {query.isError && (
            <div
              role="alert"
              className="flex flex-col items-start gap-3 rounded-2xl border border-danger/30 bg-danger-soft p-5"
            >
              <p className="flex items-center gap-2 font-semibold text-danger">
                <WarningIcon /> The documents could not be loaded.
              </p>
              <p className="text-ink-soft">Check your connection and try again.</p>
              <button
                type="button"
                onClick={() => void query.refetch()}
                className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white transition hover:bg-ink/85 active:scale-95"
              >
                Try again
              </button>
            </div>
          )}

          {query.isSuccess && all.length === 0 && (
            <div className="rounded-2xl border border-dashed border-line bg-card p-8 text-center">
              <p className="text-lg font-semibold">Nothing here yet</p>
              <p className="mt-1 text-ink-soft">
                No documents have been published. Please check back soon.
              </p>
            </div>
          )}

          {query.isSuccess && all.length > 0 && shown.length === 0 && (
            <div className="rounded-2xl border border-dashed border-line bg-card p-8 text-center">
              <p className="text-lg font-semibold">No documents match “{term}”</p>
              <p className="mt-1 text-ink-soft">Try fewer or different words.</p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                }}
                className="mt-4 rounded-full border border-line px-4 py-2 text-sm font-semibold transition hover:border-brand active:scale-95"
              >
                Clear search
              </button>
            </div>
          )}

          {shown.length > 0 && (
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-label="Documents">
              {shown.map((item, index) => (
                <DocumentCard key={item.id} item={item} index={index} />
              ))}
            </ul>
          )}

          {query.hasNextPage && (
            <div className="mt-6 text-center">
              {term && (
                <p className="mb-2 text-sm text-ink-soft">
                  Search covers the documents loaded so far.
                </p>
              )}
              <button
                type="button"
                disabled={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
                className="rounded-full border border-line bg-card px-5 py-2 font-semibold transition hover:border-brand active:scale-95 disabled:opacity-60"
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
