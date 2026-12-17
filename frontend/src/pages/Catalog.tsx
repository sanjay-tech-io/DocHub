import { useInfiniteQuery } from '@tanstack/react-query';
import { API_URL, fetchDocuments } from '../api.js';
import { formatPrice } from '../format.js';

export function Catalog() {
  const query = useInfiniteQuery({
    queryKey: ['documents'],
    queryFn: ({ signal, pageParam }) => fetchDocuments(signal, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 30_000,
  });

  if (query.isPending) return <p role="status">Loading documents…</p>;
  if (query.isError) return <p role="alert">The documents could not be loaded.</p>;

  const items = query.data.pages.flatMap((page) => page.items);
  if (items.length === 0) return <p>No documents yet.</p>;

  return (
    <section aria-label="Documents">
      <ul className="grid gap-6 sm:grid-cols-2">
        {items.map((item) => (
          <li key={item.id} className="rounded border p-3">
            {item.previewPath ? (
              <img
                src={`${API_URL}${item.previewPath}`}
                alt={`Preview of ${item.title}`}
                loading="lazy"
                className="mb-2 h-48 w-full object-contain"
              />
            ) : (
              <div className="mb-2 flex h-48 items-center justify-center bg-gray-100 text-sm text-gray-500">
                No preview
              </div>
            )}
            <h2 className="font-medium">{item.title}</h2>
            <p>{formatPrice(item.pricePaise)}</p>
            <a href={`#/doc/${item.id}`} className="underline">
              View
            </a>
          </li>
        ))}
      </ul>
      {query.hasNextPage && (
        <button
          type="button"
          className="mt-4 underline"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          Load more
        </button>
      )}
    </section>
  );
}
