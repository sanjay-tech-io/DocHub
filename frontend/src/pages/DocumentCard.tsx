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
        className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-sm transition duration-200 hover:-translate-y-1 hover:border-brand/40 hover:shadow-lg focus-visible:-translate-y-1 active:translate-y-0 active:scale-[0.98]"
      >
        <PreviewImage
          src={item.previewPath ? `${API_URL}${item.previewPath}` : null}
          alt={`First page of ${item.title}`}
          className="aspect-[4/3] border-b border-line"
          imageClassName="object-cover object-top transition-transform duration-300 group-hover:scale-[1.03]"
        />
        <div className="flex flex-1 flex-col gap-2 p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-ink-soft">
            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-brand-dark">
              {kindLabel(item.kind)}
            </span>
            {pages && <span>{pages}</span>}
          </div>
          <h3 className="line-clamp-2 text-base font-semibold leading-snug">{item.title}</h3>
          <p className="mt-auto pt-2 text-lg font-bold text-gold-ink">
            {formatPrice(item.pricePaise)}
          </p>
        </div>
      </a>
    </li>
  );
}

export function CardSkeleton() {
  return (
    <li
      aria-hidden="true"
      className="overflow-hidden rounded-2xl border border-line bg-card shadow-sm"
    >
      <div className="animate-shimmer aspect-[4/3] bg-line/70" />
      <div className="space-y-3 p-4">
        <div className="animate-shimmer h-4 w-20 rounded-full bg-line/70" />
        <div className="animate-shimmer h-5 w-5/6 rounded bg-line/70" />
        <div className="animate-shimmer h-6 w-1/3 rounded bg-line/70" />
      </div>
    </li>
  );
}
