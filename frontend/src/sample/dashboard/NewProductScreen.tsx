import { useEffect, useRef, useState, type DragEvent } from 'react';
import { LockIcon } from '../../icons.js';
import { BrowserFrame, SampleBadge } from './components.js';
import {
  COVER_FILL,
  COVERS,
  FILE_TYPES,
  NEW_PRODUCT,
  STORE,
  type Cover,
} from './sampleDashboard.js';

const PRODUCTS = '#/sample/dashboard/products';
const STEPS = ['Details', 'File and preview', 'Price and publish'];

interface Form {
  title: string;
  type: (typeof FILE_TYPES)[number];
  cover: Cover;
  description: string;
  hasFile: boolean;
  price: number;
}
type Change = (change: Partial<Form>) => void;

const rupees = (price: number) => `₹${price.toLocaleString('en-IN')}`;

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="space-y-3">
      {items.map((text) => (
        <li key={text} className="flex gap-3">
          <span aria-hidden="true" className="mt-2 size-2 shrink-0 bg-orange" />
          {text}
        </li>
      ))}
    </ul>
  );
}

function Details({ form, change }: { form: Form; change: Change }) {
  return (
    <>
      <div>
        <div className="flex justify-between gap-3">
          <label htmlFor="product-title" className="font-bold">
            Title
          </label>
          <span id="title-count" className="text-sm text-muted">
            {form.title.length}/75
          </span>
        </div>
        <input
          id="product-title"
          value={form.title}
          maxLength={75}
          aria-describedby="title-count"
          onChange={(event) => {
            change({ title: event.target.value });
          }}
          className="field mt-2"
        />
      </div>
      <fieldset>
        <legend className="font-bold">File type</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {FILE_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              aria-pressed={form.type === type}
              onClick={() => {
                change({ type });
              }}
              className={`min-h-11 cursor-pointer rounded-sm border-2 border-teal px-4 text-sm font-bold ${form.type === type ? 'bg-teal text-cream' : ''}`}
            >
              {type}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="font-bold">Cover colour</legend>
        <div className="mt-2 flex gap-4">
          {COVERS.map((cover) => (
            <button
              key={cover.id}
              type="button"
              aria-label={`${cover.label} cover`}
              aria-pressed={form.cover === cover.id}
              onClick={() => {
                change({ cover: cover.id });
              }}
              className={`size-[52px] cursor-pointer rounded-sm border-teal ${COVER_FILL[cover.id]} ${form.cover === cover.id ? 'border-[3px] shadow-[4px_4px_0_var(--color-orange)]' : 'border-2'}`}
            />
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor="product-description" className="font-bold">
          Description
        </label>
        <textarea
          id="product-description"
          rows={4}
          value={form.description}
          onChange={(event) => {
            change({ description: event.target.value });
          }}
          className="field-area mt-2"
        />
      </div>
    </>
  );
}

function FileStep({ form, change }: { form: Form; change: Change }) {
  // Nothing is uploaded here. Stopping the default keeps a dropped file from opening in the tab.
  const ignore = (event: DragEvent) => {
    event.preventDefault();
  };
  return (
    <>
      {form.hasFile ? (
        <div className="panel flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="font-bold break-all">{NEW_PRODUCT.fileName}</p>
            <p className="text-sm text-muted">{NEW_PRODUCT.fileDetails}</p>
            <span className="badge on-teal mt-2 bg-teal text-cream">Page 1 preview ready</span>
          </div>
          <button
            type="button"
            onClick={() => {
              change({ hasFile: false });
            }}
            className="btn btn-secondary"
          >
            Remove
          </button>
        </div>
      ) : (
        <div
          onDragOver={ignore}
          onDrop={ignore}
          className="flex flex-col items-center gap-3 rounded-md border-2 border-dashed border-line-strong p-8 text-center"
        >
          <p className="text-lg font-bold">Choose a file or drop it here</p>
          <p className="text-sm text-muted">
            Any type, up to 50 MB. We make the page-one preview for you.
          </p>
          <button
            type="button"
            onClick={() => {
              change({ hasFile: true });
            }}
            className="btn btn-primary"
          >
            Use sample file
          </button>
        </div>
      )}
      <Bullets
        items={[
          'Buyers see page 1 only. Every other page stays locked.',
          'The preview image is watermarked and rendered from your file.',
          'The original is delivered only after payment is confirmed.',
        ]}
      />
    </>
  );
}

function Price({ form, change }: { form: Form; change: Change }) {
  const [message, setMessage] = useState('');
  const move = (by: number) => {
    change({ price: Math.max(NEW_PRODUCT.minPrice, form.price + by) });
  };
  const step = 'btn btn-secondary size-12 px-0 text-2xl';
  return (
    <>
      <div role="group" aria-label="Price" className="flex items-center gap-4">
        <button
          type="button"
          aria-label="Lower price by 50 rupees"
          disabled={form.price <= NEW_PRODUCT.minPrice}
          onClick={() => {
            move(-NEW_PRODUCT.priceStep);
          }}
          className={step}
        >
          −
        </button>
        <span aria-live="polite" className="min-w-28 text-center font-serif text-[32px] font-bold">
          {rupees(form.price)}
        </span>
        <button
          type="button"
          aria-label="Raise price by 50 rupees"
          onClick={() => {
            move(NEW_PRODUCT.priceStep);
          }}
          className={step}
        >
          +
        </button>
      </div>
      <Bullets
        items={[
          'Your buyer needs no account. They pay once through Razorpay.',
          'You can unpublish the product at any time.',
        ]}
      />
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => {
            setMessage('This is a sample. Nothing was saved.');
          }}
          className="btn btn-lg btn-secondary"
        >
          Save as draft
        </button>
        <button
          type="button"
          onClick={() => {
            setMessage('This is a sample. Nothing was published.');
          }}
          className="btn btn-lg btn-primary"
        >
          Publish product
        </button>
      </div>
      <p role="status" className="font-bold">
        {message}
      </p>
    </>
  );
}

function Preview({ form }: { form: Form }) {
  return (
    <section
      aria-labelledby="preview-heading"
      className="on-teal flex min-w-0 flex-col gap-4 bg-teal p-5 text-cream min-[900px]:p-10"
    >
      <div>
        <h2 id="preview-heading" className="text-2xl">
          Preview
        </h2>
        <p className="eyebrow mt-1 text-cream-muted">WHAT YOUR BUYER SEES</p>
      </div>
      <BrowserFrame url={`${STORE.domain}/${STORE.slug}/${NEW_PRODUCT.slug}`}>
        <div className="p-5">
          <div className="panel mx-auto max-w-sm p-5 shadow-hard">
            <p className="eyebrow">DIGITAL PRODUCT</p>
            <h3 className="mt-2 text-2xl leading-tight break-words">
              {form.title || 'Untitled product'}
            </h3>
            <p className="mt-1 text-sm text-muted">
              {form.hasFile ? NEW_PRODUCT.fileType : `${form.type} · add a file to see page count`}
            </p>
            <div
              data-cover={form.cover}
              className={`mt-4 flex h-[130px] items-end rounded-sm p-4 ${COVER_FILL[form.cover]}`}
            >
              <p className="eyebrow">{form.hasFile ? 'PAGE 1 · VISIBLE' : 'COVER'}</p>
            </div>
            {form.hasFile && (
              <ul className="mt-4 space-y-3">
                {[2, 3].map((page) => (
                  <li
                    key={page}
                    className="flex min-h-11 items-center gap-3 rounded-sm border-2 border-dashed border-line-strong px-4 text-sm text-muted"
                  >
                    <LockIcon className="shrink-0" width={16} height={16} />
                    Page {page} · locked until payment
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-4 font-serif text-[32px] font-bold">{rupees(form.price)}</p>
            {/* A picture of the buyer's button, not a control. */}
            <p className="mt-2 rounded-sm border-2 border-teal bg-orange py-3 text-center font-bold">
              Buy and download
            </p>
          </div>
        </div>
      </BrowserFrame>
    </section>
  );
}

const HEADINGS = ['Tell us about your product', 'Add your file', 'Set your price'];

export function NewProductScreen() {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<Form>({
    title: NEW_PRODUCT.title,
    type: 'PDF',
    cover: 'teal',
    description: NEW_PRODUCT.description,
    hasFile: false,
    price: NEW_PRODUCT.price,
  });
  const change: Change = (next) => {
    setForm((current) => ({ ...current, ...next }));
  };
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  // After a step change the button that was used may be gone or disabled, so move to the heading.
  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step]);
  const go = (next: number) => {
    moved.current = true;
    setStep(next);
  };

  return (
    <main
      id="main"
      tabIndex={-1}
      className="grid min-h-screen grid-cols-[minmax(0,1fr)] outline-none min-[900px]:grid-cols-[repeat(2,minmax(0,1fr))]"
    >
      <div className="flex min-w-0 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b-2 border-teal px-5 py-3 min-[900px]:px-10">
          <a
            href={PRODUCTS}
            aria-label="Close and go back to products"
            className="flex size-11 shrink-0 items-center justify-center rounded-sm border-2 border-teal min-[900px]:size-10"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" />
            </svg>
          </a>
          <p className="font-serif text-[22px] font-bold">New product</p>
          <SampleBadge />
          <div className="ml-auto flex flex-col items-end gap-1">
            <span aria-hidden="true" className="flex gap-1">
              {STEPS.map((name, index) => (
                <span key={name} className={`h-2 w-7 ${index < step ? 'bg-teal' : 'bg-sand'}`} />
              ))}
            </span>
            <p className="text-sm font-bold">
              Step {step} of 3 · {STEPS[step - 1]}
            </p>
          </div>
        </div>
        <div className="flex flex-1 flex-col gap-6 px-5 py-6 min-[900px]:px-10 min-[900px]:py-8">
          <h1
            ref={heading}
            tabIndex={-1}
            className="leading-tight"
            style={{ fontSize: 'clamp(30px, 3.2vw, 40px)' }}
          >
            {HEADINGS[step - 1]}
          </h1>
          {step === 1 && <Details form={form} change={change} />}
          {step === 2 && <FileStep form={form} change={change} />}
          {step === 3 && <Price form={form} change={change} />}
        </div>
        <div className="flex justify-between gap-3 border-t-2 border-teal px-5 py-4 min-[900px]:px-10">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => {
              go(step - 1);
            }}
            className="btn btn-lg btn-secondary"
          >
            Back
          </button>
          {step < 3 && (
            <button
              type="button"
              onClick={() => {
                go(step + 1);
              }}
              className="btn btn-lg btn-teal"
            >
              Save and continue
            </button>
          )}
        </div>
      </div>
      <Preview form={form} />
    </main>
  );
}
