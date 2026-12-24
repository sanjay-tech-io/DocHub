import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { queryOf } from '../router.js';
import { upcomingDays, type Day } from './days.js';
import { ProductPage } from './ProductPage.js';
import { Products } from './Products.js';
import { CREATOR, PUBLISHED_PRODUCTS, type SampleProduct } from './sampleStore.js';
import { SessionFlow, type Choice } from './SessionFlow.js';

// These pages show sample data only and never talk to the backend.

const TABS = [
  { id: 'products', label: 'Digital products' },
  { id: 'sessions', label: '1-on-1 sessions' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const tabFromAddress = (): TabId =>
  queryOf(window.location.hash).get('tab') === 'sessions' ? 'sessions' : 'products';

const wrap = 'mx-auto w-full max-w-[1200px] px-5 md:px-8';
/** The store at #/sample and its product pages, which share the strip and the footer. */
export default function SampleStorefront({ route }: { route: string }) {
  const [tab, setTab] = useState<TabId>(tabFromAddress);
  // Held here, so that neither a tab nor a look at a product page loses a choice.
  const [product, setProduct] = useState<SampleProduct>(PUBLISHED_PRODUCTS[0]);
  const [choice, setChoice] = useState<Choice>({ session: null, slot: null });
  const [days] = useState<Day[]>(() => upcomingDays(new Date()));
  const productId = route.startsWith('#/sample/product/')
    ? route.slice('#/sample/product/'.length)
    : null;
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    const onChange = () => {
      setTab(tabFromAddress());
    };
    window.addEventListener('hashchange', onChange);
    return () => {
      window.removeEventListener('hashchange', onChange);
    };
  }, []);

  const select = (id: TabId) => {
    setTab(id);
    // replaceState keeps the tab in the address without a page change or a jump to the top.
    window.history.replaceState(null, '', `#/sample?tab=${id}`);
  };

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const last = TABS.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % TABS.length
        : event.key === 'ArrowLeft'
          ? (index + last) % TABS.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    const target = next === null ? undefined : TABS[next];
    if (next === null || !target) return;
    event.preventDefault();
    select(target.id);
    buttons.current[next]?.focus();
  };

  return (
    <>
      <div className="on-teal bg-teal text-cream">
        <div className={`${wrap} flex flex-wrap items-center justify-between gap-2 py-2 text-sm`}>
          <p className="font-bold">Powered by DocStore</p>
          <p className="flex flex-wrap items-center gap-2">
            <span className="badge bg-orange text-teal">SAMPLE</span>
            This is a sample storefront. Nothing here can be bought.
          </p>
        </div>
      </div>

      {productId !== null ? (
        <div className={`${wrap} py-8`}>
          <ProductPage id={productId} />
        </div>
      ) : (
        <>
          {/* The hairline keeps the header apart from the strip above, both teal. */}
          <div className="on-teal border-t border-cream/25 bg-teal text-cream">
            <div
              className={`${wrap} flex flex-col gap-4 py-10 md:flex-row md:items-center md:gap-6`}
            >
              <div
                aria-hidden="true"
                className="flex size-16 shrink-0 items-center justify-center rounded-md bg-orange font-serif text-3xl font-bold text-teal md:size-24 md:text-5xl"
              >
                {CREATOR.initial}
              </div>
              <div>
                <h1 className="text-3xl leading-tight md:text-4xl">{CREATOR.name}</h1>
                <p className="mt-2 max-w-2xl text-cream-muted">{CREATOR.tagline}</p>
              </div>
            </div>
          </div>

          <div className={`${wrap} py-10`}>
            <div
              role="tablist"
              aria-label="What this store offers"
              className="flex flex-wrap gap-3"
            >
              {TABS.map((item, index) => (
                <button
                  key={item.id}
                  ref={(element) => {
                    buttons.current[index] = element;
                  }}
                  type="button"
                  role="tab"
                  id={`tab-${item.id}`}
                  aria-controls={`panel-${item.id}`}
                  aria-selected={tab === item.id}
                  tabIndex={tab === item.id ? 0 : -1}
                  onClick={() => {
                    select(item.id);
                  }}
                  onKeyDown={(event) => {
                    onKeyDown(event, index);
                  }}
                  className={`min-h-11 cursor-pointer rounded-sm border-2 border-teal px-3 font-bold sm:px-5 ${
                    tab === item.id ? 'bg-teal text-cream' : 'text-teal'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {/* Both panels stay mounted, so a choice survives a look at the other tab. */}
            {TABS.map((item) => (
              <div
                key={item.id}
                role="tabpanel"
                id={`panel-${item.id}`}
                aria-labelledby={`tab-${item.id}`}
                hidden={tab !== item.id}
                className="mt-8"
              >
                <h2 className="sr-only">{item.label}</h2>
                {item.id === 'products' ? (
                  <Products selected={product} onSelect={setProduct} />
                ) : (
                  <SessionFlow days={days} choice={choice} onChange={setChoice} />
                )}
              </div>
            ))}
          </div>
        </>
      )}

      <footer className="on-teal mt-auto bg-teal text-cream">
        <div className={`${wrap} flex flex-wrap items-center justify-between gap-3 py-8 text-sm`}>
          <p className="font-serif text-lg font-bold">{CREATOR.name}</p>
          <a href="#/" className="inline-flex min-h-11 items-center font-bold underline">
            Powered by DocStore
          </a>
        </div>
      </footer>
    </>
  );
}
