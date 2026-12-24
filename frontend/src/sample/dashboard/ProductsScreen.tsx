import { useState } from 'react';
import { FilterPills, PageHeader, StatTile, StatusBadge } from './components.js';
import { PRODUCTS as STORE_PRODUCTS, type ProductStatus } from '../sampleStore.js';
import { COVER_FILL, PRODUCTS } from './sampleDashboard.js';

const STATUSES: readonly ProductStatus[] = ['Published', 'Unpublished', 'Draft'];
const NEW = '#/sample/dashboard/products/new';

export function ProductsScreen() {
  const [filter, setFilter] = useState<ProductStatus>('Published');
  const statusOf = (id: string) => STORE_PRODUCTS.find((p) => p.id === id)?.status ?? 'Draft';

  return (
    <>
      <PageHeader
        title="Digital products"
        subtitle="Files with a locked preview. Buyers see page one, pay once, then download the original."
      />
      <section
        aria-labelledby="upload-once"
        className="on-teal flex flex-wrap items-center justify-between gap-4 rounded-md bg-teal p-6 text-cream"
      >
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="upload-once" className="text-2xl">
            Upload once. We build the preview.
          </h2>
          <p className="mt-1 text-cream-muted">
            Any file type works. Page one becomes the public preview, and the rest stays locked
            until payment.
          </p>
        </div>
        <a href={NEW} className="btn btn-lg btn-primary border-cream">
          New product
        </a>
      </section>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-4">
        <StatTile label="Total sales" value={17} sub="Last 30 days · sample" fill="sand" />
        <StatTile label="Revenue" value="₹13,883" sub="Products only" fill="orange" />
        <StatTile label="Conversion" value="4.1%" sub="Sales per view" fill="paper" />
      </div>
      <FilterPills
        label="Filter products"
        value={filter}
        onChange={setFilter}
        options={STATUSES.map((status) => ({
          id: status,
          text: `${status} (${PRODUCTS.filter((p) => statusOf(p.id) === status).length})`,
        }))}
      />
      <ul aria-label="Products" className="space-y-3">
        {PRODUCTS.filter((p) => statusOf(p.id) === filter).map((product) => (
          <li key={product.id} className="panel card-lift flex flex-wrap items-center gap-4 p-4">
            <span
              aria-hidden="true"
              className={`size-14 shrink-0 rounded-sm ${COVER_FILL[product.cover]}`}
            />
            <div className="min-w-0 flex-1 basis-48">
              <h2 className="text-xl leading-tight">{product.title}</h2>
              <p className="text-sm text-muted">
                {product.type} · {product.preview}
              </p>
            </div>
            <span className="font-serif text-xl font-bold">{product.price}</span>
            <span className="text-sm whitespace-nowrap">{product.sold} sold</span>
            <StatusBadge status={statusOf(product.id)} />
            <a href={NEW} className="btn btn-secondary" aria-label={`Edit ${product.title}`}>
              Edit
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
