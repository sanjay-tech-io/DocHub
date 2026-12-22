import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { LockIcon } from '../icons.js';
import { queryOf } from '../router.js';
import { upcomingDays, type Day } from './days.js';
import {
  COVER_STYLE,
  CREATOR,
  PRODUCTS,
  SESSION,
  SLOT_TIMES,
  TAKEN,
  type SampleProduct,
} from './sampleStore.js';

// This page shows sample data only and never talks to the backend.

const TABS = [
  { id: 'products', label: 'Digital products' },
  { id: 'sessions', label: '1-on-1 sessions' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const tabFromAddress = (): TabId =>
  queryOf(window.location.hash).get('tab') === 'sessions' ? 'sessions' : 'products';

const wrap = 'mx-auto w-full max-w-[1200px] px-5 md:px-8';
const columns =
  'grid items-start gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,300px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)]';
const aside = 'panel p-6 md:sticky md:top-6';

/** A buy button that only says that nothing can be bought. */
function SampleBuy({ label, className }: { label: string; className: string }) {
  const [asked, setAsked] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setAsked(true);
        }}
        className={`btn btn-lg w-full ${className}`}
      >
        {label}
      </button>
      <p role="status" className="mt-3 text-sm font-bold">
        {asked ? 'This is a sample. Payments are switched off here.' : ''}
      </p>
    </>
  );
}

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
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      // The padding makes up the third pixel, so selecting a card moves nothing.
      className={`card-lift flex w-full cursor-pointer flex-col overflow-hidden rounded-md border-teal bg-paper text-left ${
        selected ? 'border-[3px] shadow-hard-orange' : 'border-2 p-px'
      }`}
    >
      <span className={`flex h-[150px] flex-col justify-between p-4 ${COVER_STYLE[product.cover]}`}>
        <span className="eyebrow">PAGE 1 PREVIEW</span>
        <span className="font-serif text-xl font-bold leading-tight">{product.title}</span>
      </span>
      <span className="flex flex-1 flex-col gap-2 p-4">
        <span className="text-sm text-muted">{product.type}</span>
        <span className="font-serif text-2xl font-bold">{product.price}</span>
      </span>
    </button>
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
    </section>
  );
}

function Products() {
  const [selected, setSelected] = useState<SampleProduct>(PRODUCTS[0]);
  return (
    <div className={columns}>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-6">
        {PRODUCTS.map((product) => (
          <li key={product.id} className="flex">
            <ProductCard
              product={product}
              selected={product.id === selected.id}
              onSelect={() => {
                setSelected(product);
              }}
            />
          </li>
        ))}
      </ul>
      <ProductPanel product={selected} />
    </div>
  );
}

function Sessions() {
  const [days] = useState<Day[]>(() => upcomingDays(new Date()));
  const [chosen, setChosen] = useState<{ day: Day; time: string } | null>(null);

  return (
    <div className={columns}>
      <div>
        <div className="panel flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h3 className="text-xl">{SESSION.title}</h3>
            <p className="text-sm text-muted">{SESSION.details}</p>
          </div>
          <p className="font-serif text-2xl font-bold">{SESSION.price}</p>
        </div>
        <div className="mt-6 grid gap-6 md:grid-cols-3 md:gap-3 lg:gap-4">
          {days.map((day, dayIndex) => (
            <div key={day.key} role="group" aria-label={day.short}>
              <p className="font-serif text-lg font-bold">{day.weekday}</p>
              <p className="text-sm text-muted">{day.dateLine}</p>
              <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-1">
                {SLOT_TIMES.map((time, timeIndex) => {
                  const taken = TAKEN[dayIndex]?.includes(timeIndex) ?? false;
                  const selected = chosen?.day.key === day.key && chosen.time === time;
                  return (
                    <button
                      key={time}
                      type="button"
                      disabled={taken}
                      aria-pressed={selected}
                      onClick={() => {
                        setChosen({ day, time });
                      }}
                      className={`min-h-11 rounded-sm border-2 font-bold ${
                        taken
                          ? 'cursor-not-allowed border-dashed border-line-strong text-muted line-through'
                          : `cursor-pointer border-teal ${selected ? 'bg-orange' : 'bg-paper'}`
                      }`}
                    >
                      {time}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <section aria-label="Your booking" className={`${aside} shadow-hard-orange-lg`}>
        <p className="eyebrow">YOUR BOOKING</p>
        <h3 className="mt-2 text-2xl">{SESSION.title}</h3>
        <div aria-live="polite">
          {chosen ? (
            <div className="mt-4 rounded-sm bg-orange p-4">
              <p className="eyebrow">YOUR TIME</p>
              <p className="mt-1 font-serif text-xl font-bold">
                {chosen.day.short} · {chosen.time} IST
              </p>
              <p className="text-sm font-bold">{SESSION.length}</p>
            </div>
          ) : (
            <p className="mt-4 rounded-sm border-2 border-dashed border-line-strong p-4 text-muted">
              Choose a time on the left to continue.
            </p>
          )}
        </div>
        {chosen && (
          <div className="mt-5">
            <p className="font-serif text-[32px] font-bold">{SESSION.price}</p>
            <div className="mt-3">
              <SampleBuy
                key={`${chosen.day.key} ${chosen.time}`}
                label="Book and pay"
                className="btn-teal"
              />
            </div>
          </div>
        )}
        <p className="mt-3 text-sm text-muted">
          Your slot is held for 10 minutes while you pay. After payment you get a private video link
          by email. It works from 10 minutes before the start.
        </p>
      </section>
    </div>
  );
}

export default function SampleStorefront() {
  const [tab, setTab] = useState<TabId>(tabFromAddress);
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

      {/* The hairline keeps the header apart from the strip above, both teal. */}
      <div className="on-teal border-t border-cream/25 bg-teal text-cream">
        <div className={`${wrap} flex flex-col gap-4 py-10 md:flex-row md:items-center md:gap-6`}>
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
        <div role="tablist" aria-label="What this store offers" className="flex flex-wrap gap-3">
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
            {item.id === 'products' ? <Products /> : <Sessions />}
          </div>
        ))}
      </div>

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
