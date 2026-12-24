import { LockIcon } from '../icons.js';
import { aside } from './Products.js';
import { SampleBuy } from './SampleBuy.js';
import { PUBLISHED_PRODUCTS } from './sampleStore.js';

const LOCKED_SHOWN = [2, 3, 4];
const GETS = [
  'The original file, untouched',
  'Download link right after payment',
  'No account to create',
];
const locked =
  'flex min-h-12 items-center gap-3 rounded-sm border-2 border-dashed border-line-strong px-4 text-sm text-muted';

const back = (
  <a href="#/sample?tab=products" className="inline-flex min-h-11 items-center font-bold underline">
    All products
  </a>
);

/** One sample product, at #/sample/product/{id}. */
export function ProductPage({ id }: { id: string }) {
  const product = PUBLISHED_PRODUCTS.find((item) => item.id === id);
  if (!product) {
    return (
      <div className="panel max-w-xl p-6">
        <h1 className="text-3xl">Product not found</h1>
        <p className="mt-2 text-muted">This store has no product at this address.</p>
        <div className="mt-3">{back}</div>
      </div>
    );
  }
  const remaining = (product.pages ?? 0) - 1 - LOCKED_SHOWN.length;

  return (
    <>
      <nav aria-label="Breadcrumb">{back}</nav>
      <h1 className="mt-3 text-3xl leading-tight md:text-4xl">{product.title}</h1>
      <p className="mt-2 text-muted">{product.type}</p>

      <div className="mt-8 grid items-start gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,300px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
        <div>
          <div className="panel p-6 shadow-hard">
            <p className="eyebrow">Page 1</p>
            <p className="mt-3 font-serif text-2xl font-bold">{product.title}</p>
            <span className="mt-3 block h-1 w-16 bg-teal" />
            <span className="mt-4 block h-2 bg-line" />
            <span className="mt-2 block h-2 w-4/5 bg-line" />
          </div>
          <ul aria-label="Locked pages" className="mt-6 space-y-3">
            {LOCKED_SHOWN.map((page) => (
              <li key={page} className={locked}>
                <LockIcon className="shrink-0" width={16} height={16} />
                Page {page} · locked until payment
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm font-bold">
            {product.pages === undefined
              ? '+ the rest of the file locked'
              : `+ ${remaining} more pages locked`}
          </p>
        </div>

        <section aria-label="Buy this product" className={`${aside} shadow-hard-lg`}>
          <p className="font-serif text-[32px] font-bold">{product.price}</p>
          <div className="mt-3">
            <SampleBuy key={product.id} label="Buy and download" className="btn-primary" />
          </div>
          <p className="mt-2 text-sm text-muted">
            Pay once through Razorpay. No account needed. You get the original file after payment.
          </p>
          <h2 className="mt-5 text-xl">What you get</h2>
          <ul className="mt-3 space-y-2">
            {GETS.map((text) => (
              <li key={text} className="flex gap-3">
                <span aria-hidden="true" className="mt-2 size-2 shrink-0 bg-orange" />
                {text}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section aria-labelledby="about-product" className="mt-10 max-w-2xl">
        <h2 id="about-product" className="text-2xl">
          About this product
        </h2>
        <p className="mt-3">{product.description}</p>
      </section>
    </>
  );
}
