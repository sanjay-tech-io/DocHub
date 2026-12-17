import { useQuery } from '@tanstack/react-query';
import type { PublicDocument } from '@docstore/shared';
import { API_URL, fetchDocument } from '../api.js';
import { formatPrice, formatSize } from '../format.js';

/** More locked placeholders than this are summarised, so a huge document does not make a huge page. */
const MAX_LOCKED_SHOWN = 20;

export function LockedPages({ document }: { document: PublicDocument }) {
  const total = document.pageCount ?? 0;
  const locked = Math.max(0, total - 1);
  const shown = Math.min(locked, MAX_LOCKED_SHOWN);
  return (
    <ol className="mt-4 space-y-3" aria-label="Locked pages">
      {Array.from({ length: shown }, (_, index) => (
        <li
          key={index}
          className="flex items-center justify-between rounded border border-dashed p-4"
        >
          <span>Page {index + 2} is locked</span>
          <button type="button" disabled className="rounded border px-3 py-1">
            Buy for {formatPrice(document.pricePaise)}
          </button>
        </li>
      ))}
      {locked > shown && (
        <li className="p-2 text-sm text-gray-600">…and {locked - shown} more locked pages.</li>
      )}
    </ol>
  );
}

export function DocumentView({ id }: { id: string }) {
  const query = useQuery({
    queryKey: ['document', id],
    queryFn: ({ signal }) => fetchDocument(id, signal),
    staleTime: 30_000,
  });

  if (query.isPending) return <p role="status">Loading…</p>;
  if (query.isError) return <p role="alert">This document could not be found.</p>;
  const document = query.data;

  return (
    <article>
      <p>
        <a href="#/" className="underline">
          ← All documents
        </a>
      </p>
      <h2 className="mt-2 text-xl font-semibold">{document.title}</h2>
      <p className="mt-1">{formatPrice(document.pricePaise)}</p>
      <p className="mt-2 whitespace-pre-line">{document.description}</p>
      <p className="mt-2 text-sm text-gray-600">
        {document.fileName} · {formatSize(document.sizeBytes)}
        {document.pageCount
          ? ` · ${document.pageCount} page${document.pageCount === 1 ? '' : 's'}`
          : ''}
      </p>

      {document.previewPath ? (
        <figure className="mt-4">
          <img
            src={`${API_URL}${document.previewPath}`}
            alt={`Preview of ${document.title}`}
            className="max-w-full border"
          />
          {document.pageCount === 1 && (
            <figcaption className="text-sm text-gray-600">
              This document has one page. Only part of it is shown.
            </figcaption>
          )}
        </figure>
      ) : (
        <p className="mt-4 text-gray-600">There is no preview for this file type.</p>
      )}

      <LockedPages document={document} />

      {document.samplePath && (
        <p className="mt-4">
          <a className="underline" href={`${API_URL}${document.samplePath}`}>
            Download the free sample
          </a>
        </p>
      )}
      <p className="mt-6">
        <button type="button" disabled className="rounded border px-4 py-2">
          Buy for {formatPrice(document.pricePaise)}
        </button>
      </p>
    </article>
  );
}
