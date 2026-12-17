import type { PublicDocumentSummary } from '@docstore/shared';
import { API_URL } from '../api.js';
import { PreviewImage } from '../components/PreviewImage.js';
import { formatPrice, kindLabel, pageLabel } from '../format.js';

export function DocumentCard({ item, index }: { item: PublicDocumentSummary; index: number }) {
  const pages = pageLabel(item.pageCount);
  return (
    <li
      className="animate-fade-up"
      // Cards appear one after another, a little apart, only for the first few.
      style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}
    >
      <a
        href={`#/doc/${item.id}`}
        className="group flex h-full flex-col overflow-hidden rounded-md border border-line bg-card transition-colors duration-150 hover:border-ink"
      >
        <PreviewImage
          src={item.previewPath ? `${API_URL}${item.previewPath}` : null}
          alt={`First page of ${item.title}`}
          className="aspect-[4/3] border-b border-line"
          imageClassName="object-cover object-top "
        />
        <div className="flex flex-1 flex-col gap-2 p-4">
          <div className="flex items-center gap-2 text-xs text-ink-soft">
            <span className="badge bg-sunk text-ink">{kindLabel(item.kind)}</span>
            {pages && <span>{pages}</span>}
          </div>
          <h3 className="line-clamp-2 font-serif text-base font-semibold leading-snug">
            {item.title}
          </h3>
          <p className="mt-auto pt-2 text-lg font-semibold text-ink">
            <span className="rounded-sm bg-accent px-2">{formatPrice(item.pricePaise)}</span>
          </p>
        </div>
      </a>
    </li>
  );
}

export function CardSkeleton() {
  return (
    <li aria-hidden="true" className="overflow-hidden rounded-md border border-line bg-card">
      <div className="animate-shimmer aspect-[4/3] bg-line/70" />
      <div className="space-y-4 p-4">
        <div className="animate-shimmer h-4 w-24 rounded-sm bg-line/70" />
        <div className="animate-shimmer h-6 w-5/6 rounded-sm bg-line/70" />
        <div className="animate-shimmer h-6 w-1/3 rounded-sm bg-line/70" />
      </div>
    </li>
  );
}
