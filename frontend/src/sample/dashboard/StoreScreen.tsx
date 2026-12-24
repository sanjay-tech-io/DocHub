import { useState } from 'react';
import { BrowserFrame, PageHeader } from './components.js';
import { COVER_FILL, COVERS, STORE, type Cover } from './sampleDashboard.js';

const CARDS = [
  { title: 'Contract Kit', price: '₹799', cover: 'teal' },
  { title: 'Content Planner', price: '₹499', cover: 'orange' },
  { title: 'Strategy call', price: '₹1,500', cover: 'sand' },
] as const;

export function StoreScreen() {
  const [name, setName] = useState<string>(STORE.name);
  const [tagline, setTagline] = useState<string>(STORE.tagline);
  const [slug, setSlug] = useState<string>(STORE.slug);
  const [colour, setColour] = useState<Cover>('orange');
  const [email, setEmail] = useState<string>(STORE.contactEmail);
  const [saved, setSaved] = useState(false);
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? '?';

  return (
    <>
      <PageHeader
        title="Store settings"
        subtitle="This is the page your customers see. Changes show on the right as you make them."
      />
      <div className="grid items-start gap-6 min-[900px]:grid-cols-[minmax(340px,1fr)_minmax(0,1fr)]">
        <form
          aria-label="Store settings"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setSaved(true);
          }}
          className="panel flex flex-col gap-5 p-5"
        >
          <div>
            <label htmlFor="store-name" className="font-bold">
              Store name
            </label>
            <input
              id="store-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
              className="field mt-2"
            />
          </div>
          <div>
            <label htmlFor="store-tagline" className="font-bold">
              Tagline
            </label>
            <textarea
              id="store-tagline"
              rows={3}
              value={tagline}
              onChange={(event) => {
                setTagline(event.target.value);
              }}
              className="field-area mt-2"
            />
          </div>
          <div>
            <label htmlFor="store-link" className="font-bold">
              Your link
            </label>
            <div className="mt-2 flex">
              <span className="flex items-center rounded-l-sm border border-r-0 border-line-strong bg-sand px-2 text-sm">
                {STORE.domain}/
              </span>
              <input
                id="store-link"
                value={slug}
                aria-describedby="link-hint"
                autoCapitalize="off"
                spellCheck={false}
                onChange={(event) => {
                  setSlug(event.target.value);
                }}
                className="field min-w-0 rounded-l-none px-3"
              />
            </div>
            <p id="link-hint" className="mt-1 text-sm text-muted">
              The domain is an example in this mock.
            </p>
          </div>
          <fieldset aria-describedby="avatar-hint">
            <legend className="font-bold">Avatar colour</legend>
            <div className="mt-2 flex gap-4">
              {COVERS.map((cover) => (
                <button
                  key={cover.id}
                  type="button"
                  aria-label={`${cover.label} avatar`}
                  aria-pressed={colour === cover.id}
                  onClick={() => {
                    setColour(cover.id);
                  }}
                  className={`size-[52px] cursor-pointer rounded-sm border-teal ${COVER_FILL[cover.id]} ${colour === cover.id ? 'border-[3px] shadow-[4px_4px_0_var(--color-orange)]' : 'border-2'}`}
                />
              ))}
            </div>
            <p id="avatar-hint" className="mt-2 text-sm text-muted">
              The avatar shows the first letter of your store name.
            </p>
          </fieldset>
          <div>
            <label htmlFor="store-email" className="font-bold">
              Contact email <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              id="store-email"
              type="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
              }}
              className="field mt-2"
            />
          </div>
          <button type="submit" className="btn btn-lg btn-teal self-start">
            Save changes
          </button>
          <p role="status" className="font-bold">
            {saved ? 'This is a sample. Nothing was saved.' : ''}
          </p>
        </form>

        <section aria-labelledby="live" className="min-w-0">
          <h2 id="live" className="eyebrow mb-3 font-sans">
            LIVE PREVIEW
          </h2>
          <BrowserFrame url={`${STORE.domain}/${slug}`}>
            <div className="on-teal flex flex-wrap items-center gap-4 bg-teal p-5 text-cream">
              <span
                aria-hidden="true"
                data-colour={colour}
                className={`flex size-[72px] shrink-0 items-center justify-center rounded-md border-2 border-cream font-serif text-3xl font-bold ${COVER_FILL[colour]}`}
              >
                {initial}
              </span>
              <div className="min-w-0 flex-1 basis-40 break-words">
                <p className="font-serif text-2xl leading-tight font-bold">{name}</p>
                <p className="mt-1 text-sm text-cream-muted">{tagline}</p>
              </div>
            </div>
            <ul className="grid grid-cols-[repeat(auto-fit,minmax(100px,1fr))] gap-3 p-4">
              {CARDS.map((card) => (
                <li
                  key={card.title}
                  className="overflow-hidden rounded-md border-2 border-teal bg-paper"
                >
                  <span aria-hidden="true" className={`block h-12 ${COVER_FILL[card.cover]}`} />
                  <span className="block p-2">
                    <span className="block text-xs font-bold">{card.title}</span>
                    <span className="block font-serif font-bold">{card.price}</span>
                  </span>
                </li>
              ))}
            </ul>
          </BrowserFrame>
        </section>
      </div>
    </>
  );
}
