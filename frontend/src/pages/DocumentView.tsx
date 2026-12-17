import { useQuery } from '@tanstack/react-query';
import type { PublicDocument } from '@docstore/shared';
import { API_URL, fetchDocument } from '../api.js';
import { PreviewImage } from '../components/PreviewImage.js';
import { formatPrice, formatSize, kindLabel, pageLabel } from '../format.js';
import { ArrowLeftIcon, DownloadIcon, LockIcon } from '../icons.js';

/** More locked placeholders than this are summarised, so a huge document does not make a huge page. */
const MAX_LOCKED_SHOWN = 20;

function BuyBox({ document, className = '' }: { document: PublicDocument; className?: string }) {
  return (
    <div className={className}>
      <p className="font-serif text-3xl font-semibold text-ink">
        <span className="rounded-sm bg-accent px-2">{formatPrice(document.pricePaise)}</span>
      </p>
      <button
        type="button"
        disabled
        aria-describedby={`buy-note-${document.id}`}
        className="btn btn-lg mt-4 w-full border-line-strong bg-sunk text-ink-soft"
      >
        Payments coming soon
      </button>
      <p id={`buy-note-${document.id}`} className="mt-2 text-sm text-ink-soft">
        You will be able to buy and download the full file here.
      </p>
    </div>
  );
}

/** Everything the buyer does not get to see yet. Always shown, whatever is known about the file. */
export function LockedContent({ document }: { document: PublicDocument }) {
  const total = document.pageCount ?? 0;
  const locked = total > 1 ? total - 1 : 0;
  const shown = Math.min(locked, MAX_LOCKED_SHOWN);

  if (locked === 0) {
    const text =
      total === 1
        ? 'This document has one page. Only part of it is shown above.'
        : document.previewPath
          ? 'The number of pages is not known.'
          : 'There is no preview for this kind of file.';
    return (
      <section
        aria-label="Locked content"
        className="mt-8 flex items-start gap-4 rounded-md border border-dashed border-ink/40 bg-accent-soft p-6"
      >
        <LockIcon className="shrink-0 text-ink" width={24} height={24} />
        <div>
          <h2 className="text-lg font-semibold text-ink">Full file unlocks after payment</h2>
          <p className="mt-2 text-ink-soft">{text}</p>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="locked-heading" className="mt-8">
      <h2 id="locked-heading" className="flex items-center gap-2 text-lg font-semibold text-ink">
        <LockIcon /> Full file unlocks after payment
      </h2>
      <ol className="mt-4 space-y-2" aria-label="Locked pages">
        {Array.from({ length: shown }, (_, index) => (
          <li
            key={index}
            className="animate-fade-up flex items-center gap-4 rounded-md border border-dashed border-ink/40 bg-accent-soft p-4"
            style={{ animationDelay: `${Math.min(index, 6) * 50}ms` }}
          >
            <span
              aria-hidden="true"
              className="flex h-16 w-12 shrink-0 flex-col justify-center gap-2 rounded-sm bg-card/80 px-2"
            >
              <span className="h-1 bg-ink/20" />
              <span className="h-1 w-3/4 bg-ink/20" />
              <span className="h-1 bg-ink/20" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Page {index + 2} is locked</p>
              <p className="text-sm text-ink-soft">Unlocks after payment</p>
            </div>
            <LockIcon className="shrink-0 text-ink" />
          </li>
        ))}
        {locked > shown && (
          <li className="px-2 text-sm text-ink-soft">…and {locked - shown} more locked pages.</li>
        )}
      </ol>
    </section>
  );
}

export function DocumentView({ id }: { id: string }) {
  const query = useQuery({
    queryKey: ['document', id],
    queryFn: ({ signal }) => fetchDocument(id, signal),
    staleTime: 30_000,
  });

  const back = (
    <a
      href="#/"
      className="inline-flex items-center gap-2 py-2 text-sm font-semibold text-ink underline"
    >
      <ArrowLeftIcon width={16} height={16} /> All documents
    </a>
  );

  if (query.isPending) {
    return (
      <div role="status" aria-label="Loading document" className="space-y-4">
        {back}
        <div className="animate-shimmer h-8 w-2/3 rounded bg-line/70" />
        <div className="animate-shimmer aspect-[3/4] max-w-xl rounded-md bg-line/70" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="space-y-4">
        {back}
        <div role="alert" className="rounded-md border border-line bg-card p-8 text-center">
          <p className="text-lg font-semibold">This document could not be found</p>
          <p className="mt-1 text-ink-soft">It may have been removed, or the link is not right.</p>
        </div>
      </div>
    );
  }

  const document = query.data;
  const pages = pageLabel(document.pageCount);

  return (
    <article className="pb-28 lg:pb-0">
      {back}
      <div className="mt-4 grid gap-8 lg:grid-cols-[1fr_320px]">
        <div className="animate-fade-up min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="badge bg-sunk text-ink">
              {kindLabel(document.kind, document.fileName)}
            </span>
            {pages && <span className="text-ink-soft">{pages}</span>}
          </div>
          <h1 className="mt-4 text-3xl font-semibold leading-tight tracking-tight">
            {document.title}
          </h1>
          {document.description && (
            <p className="mt-4 whitespace-pre-line text-lg text-ink-soft">{document.description}</p>
          )}

          {document.previewPath && (
            <figure className="mt-8">
              <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink underline">
                Free preview · Page 1
              </p>
              <PreviewImage
                src={`${API_URL}${document.previewPath}`}
                alt={`Page 1 of ${document.title}`}
                eager
                className="min-h-72 max-w-2xl rounded-md border border-line bg-card"
                imageClassName="h-auto w-full"
              />
            </figure>
          )}

          <LockedContent document={document} />

          {document.samplePath && (
            <p className="mt-8">
              <a href={`${API_URL}${document.samplePath}`} className="btn btn-secondary">
                <DownloadIcon /> Download the free sample
              </a>
            </p>
          )}
        </div>

        <aside className="hidden lg:block">
          <div className="sticky top-8 space-y-6 rounded-md border border-line bg-card p-6">
            <BuyBox document={document} />
            <dl className="space-y-2 border-t border-line pt-4 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-ink-soft">File</dt>
                <dd className="min-w-0 truncate">{document.fileName}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-soft">Size</dt>
                <dd>{formatSize(document.sizeBytes)}</dd>
              </div>
              {pages && (
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-soft">Length</dt>
                  <dd>{pages}</dd>
                </div>
              )}
            </dl>
          </div>
        </aside>
      </div>

      {/* On small screens the price and button stay in view at the bottom. */}
      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-paper/95 p-4 backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-4xl items-center gap-4">
          <p className="font-serif text-xl font-semibold text-ink">
            <span className="rounded-sm bg-accent px-2">{formatPrice(document.pricePaise)}</span>
          </p>
          <button
            type="button"
            disabled
            className="btn btn-lg flex-1 border-line-strong bg-sunk text-ink-soft"
          >
            Payments coming soon
          </button>
        </div>
      </div>
    </article>
  );
}
