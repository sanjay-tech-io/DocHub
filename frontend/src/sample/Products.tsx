import { LockIcon } from '../icons.js';
import { SampleBuy } from './SampleBuy.js';
import { COVER_STYLE, PUBLISHED_PRODUCTS, type SampleProduct } from './sampleStore.js';

export const columns =
  'grid items-start gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,300px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)]';
export const aside = 'panel p-6 md:sticky md:top-6';

const productHref = (product: SampleProduct) => `#/sample/product/${product.id}`;

/**
 * Two controls, not nested: a button laid over the whole card selects it, and the title, raised
 * above that button, is a link to the product's page.
 */
function ProductCard({
  product,
  selected,
  onSelect,
}: {
  product: SampleProduct;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <div
      // The padding makes up the third pixel, so selecting a card moves nothing.
      className={`card-lift relative flex w-full flex-col rounded-md border-teal bg-paper ${
        selected ? 'border-[3px] shadow-hard-orange' : 'border-2 p-px'
      }`}
    >
      <div className={`flex h-[150px] flex-col justify-between p-4 ${COVER_STYLE[product.cover]}`}>
        <p className="eyebrow">PAGE 1 PREVIEW</p>
        <h3 className="text-xl leading-tight">
          <a
            href={productHref(product)}
            className="relative z-10 inline-flex min-h-11 items-center hover:underline focus-visible:outline-current"
          >
            {product.title}
          </a>
        </h3>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <p className="text-sm text-muted">{product.type}</p>
        <p className="font-serif text-2xl font-bold">{product.price}</p>
      </div>
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`Quick view: ${product.title}`}
        onClick={onSelect}
        className="absolute inset-0 cursor-pointer rounded-md"
      />
    </div>
  );
}

function ProductPanel({ product }: { product: SampleProduct }) {
  return (
    <section aria-label="Selected product" className={`${aside} shadow-hard-lg`}>
      <p className="eyebrow">SELECTED PRODUCT</p>
      <h3 className="mt-2 text-2xl leading-tight">{product.title}</h3>
      <p className="mt-1 text-sm text-muted">{product.type}</p>
      <div className={`mt-4 flex h-[140px] items-end rounded-sm p-4 ${COVER_STYLE[product.cover]}`}>
        <p className="eyebrow">PAGE 1 · VISIBLE</p>
      </div>
      <ul className="mt-4 space-y-3">
        {[2, 3].map((page) => (
          <li
            key={page}
            className="flex min-h-12 items-center gap-3 rounded-sm border-2 border-dashed border-line-strong px-4 text-sm text-muted"
          >
            <LockIcon className="shrink-0" width={16} height={16} />
            Page {page} · locked until payment
          </li>
        ))}
      </ul>
      <p className="mt-5 font-serif text-[32px] font-bold">{product.price}</p>
      <div className="mt-3">
        {/* Keyed, so the message goes away when another product is chosen. */}
        <SampleBuy key={product.id} label="Buy and download" className="btn-primary" />
      </div>
      <p className="mt-2 text-sm text-muted">
        Pay once through Razorpay. No account needed. You get the original file after payment.
      </p>
      <a href={productHref(product)} className="btn btn-lg btn-secondary mt-4 w-full">
        View details
      </a>
    </section>
  );
}

export function Products({
  selected,
  onSelect,
}: {
  selected: SampleProduct;
  onSelect: (product: SampleProduct) => void;
}) {
  return (
    <div className={columns}>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-6">
        {PUBLISHED_PRODUCTS.map((product) => (
          <li key={product.id} className="flex">
            <ProductCard
              product={product}
              selected={product.id === selected.id}
              onSelect={() => {
                onSelect(product);
              }}
            />
          </li>
        ))}
      </ul>
      <ProductPanel product={selected} />
    </div>
  );
}
