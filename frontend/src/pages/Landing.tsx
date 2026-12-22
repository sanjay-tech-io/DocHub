import { useEffect, type ReactNode } from 'react';
import { LockIcon } from '../icons.js';
import { revealPendingSection } from '../router.js';

const wrap = 'mx-auto w-full max-w-[1200px] px-5 md:px-8';

const STEPS = [
  {
    label: 'YOU, THE CREATOR',
    steps: [
      ['Upload your file', 'Any type. We make the page-one preview for you.'],
      ['Set your price', 'Or open session slots on your calendar.'],
      ['Share your link', 'Your storefront is ready to send to customers.'],
    ],
  },
  {
    label: 'YOUR CUSTOMER',
    steps: [
      ['Preview', 'See page one before deciding.'],
      ['Pay', 'Pay once through Razorpay. No account needed.'],
      ['Download or join', 'Get the original file, or the private video room at session time.'],
    ],
  },
] as const;

const SLOTS = [
  ['10:00', 'open'],
  ['11:30', 'taken'],
  ['14:00', 'open'],
  ['15:30', 'selected'],
  ['17:00', 'open'],
  ['18:30', 'taken'],
] as const;

const SLOT_STYLE = {
  open: 'border-solid border-teal bg-paper',
  taken: 'border-dashed border-line-strong line-through text-muted',
  selected: 'border-solid border-teal bg-orange',
};

function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="eyebrow flex items-center gap-2">
      <span aria-hidden="true" className="size-2.5 shrink-0 bg-orange" />
      {children}
    </p>
  );
}

function SectionTitle({ children, className = '' }: { children: ReactNode; className?: string }) {
  // Focusable from script only, so that the nav can move the keyboard here.
  return (
    <h2 tabIndex={-1} className={`title-section ${className}`}>
      {children}
    </h2>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="mt-6 space-y-3">
      {items.map((text) => (
        <li key={text} className="flex gap-3">
          <span aria-hidden="true" className="mt-2 size-2 shrink-0 bg-orange" />
          {text}
        </li>
      ))}
    </ul>
  );
}

const rule = <span className="mt-3 block h-1 w-16 bg-teal" />;
const lines = (
  <span className="mt-4 block space-y-2">
    <span className="block h-2 bg-line" />
    <span className="block h-2 w-4/5 bg-line" />
  </span>
);

/** Decoration made of CSS and inline SVG. The figures are samples, not sales. */
function HeroIllustration() {
  return (
    <div
      aria-hidden="true"
      className="relative mx-auto h-[470px] w-full max-w-[460px] select-none lg:h-[510px]"
    >
      <div className="animate-float absolute left-1 top-3 w-[230px] lg:w-[290px]">
        <div className="panel -rotate-3 p-4 shadow-hard lg:p-5">
          <p className="eyebrow">SAMPLE GUIDE · PAGE 1</p>
          <p className="mt-2 font-serif text-xl font-bold leading-tight lg:text-2xl">
            Freelance Contract Kit
          </p>
          {rule}
          {lines}
          <div className="mt-4 flex h-40 flex-col items-center gap-2 rounded-sm bg-orange p-3 text-center text-sm font-bold lg:h-44">
            <LockIcon width={24} height={24} />
            Pages 2 to 24 unlock after payment
          </div>
        </div>
      </div>
      <div
        className="animate-float absolute bottom-3 right-2 w-[210px] lg:w-[250px]"
        style={{ animationDelay: '-3s' }}
      >
        <div className="rounded-md bg-teal p-4 text-cream shadow-hard-orange lg:p-5">
          <p className="eyebrow text-orange">1-ON-1 SESSION</p>
          <p className="mt-1 font-serif text-xl font-bold">Portfolio review</p>
          <p className="mt-1 text-sm text-cream-muted">Thursday, 6:30 PM IST · 45 min</p>
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="font-serif text-2xl font-bold">₹1,500</span>
            <span className="rounded-sm bg-orange px-4 py-2 text-sm font-bold text-teal">Book</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Landing() {
  useEffect(revealPendingSection, []);

  return (
    <>
      <section
        aria-labelledby="hero-title"
        className={`${wrap} grid items-center gap-10 py-12 md:grid-cols-2 md:py-20`}
      >
        <div>
          <Eyebrow>FOR CREATORS, COACHES AND CONSULTANTS</Eyebrow>
          <h1 id="hero-title" className="title-hero mt-4">
            Sell your know-how. Keep your calendar full.
          </h1>
          <p className="mt-5 max-w-xl text-lg">
            Upload a guide, template or any file and let buyers preview the first page. Open slots
            for paid 1-on-1 sessions. Everything lives on one storefront with your name on it.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <a href="#/start" className="btn btn-lg btn-primary">
              Start selling
            </a>
            <a href="#/sample" className="btn btn-lg btn-secondary">
              See a sample storefront
            </a>
          </div>
          <p className="mt-4 text-sm text-muted">
            Payments through Razorpay. Your buyers never need an account.
          </p>
        </div>
        <HeroIllustration />
      </section>

      <section id="how-it-works" className="on-teal scroll-mt-4 bg-teal py-16 text-cream md:py-24">
        <div className={wrap}>
          <SectionTitle>One flow, two sides.</SectionTitle>
          <p className="mt-3 max-w-2xl text-cream-muted">
            You set up the store once. Your customers get a simple path from preview to purchase.
          </p>
          <div className="mt-10 grid gap-6 md:grid-cols-2">
            {STEPS.map((panel) => (
              <div key={panel.label} className="rounded-sm border border-cream/25 p-6">
                <h3 className="eyebrow font-sans">{panel.label}</h3>
                <ol className="mt-5 space-y-6">
                  {panel.steps.map(([title, text], index) => (
                    <li key={title} className="flex gap-5">
                      <span
                        aria-hidden="true"
                        className="w-6 shrink-0 font-serif text-4xl font-bold leading-none text-orange"
                      >
                        {index + 1}
                      </span>
                      <div>
                        <p className="font-bold">{title}</p>
                        <p className="mt-1 text-cream-muted">{text}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="digital-products" className="scroll-mt-4 py-16 md:py-24">
        <div className={`${wrap} grid items-center gap-10 md:grid-cols-2`}>
          <div>
            <Eyebrow>DIGITAL PRODUCTS</Eyebrow>
            <SectionTitle className="mt-4">Show the first page. Lock the rest.</SectionTitle>
            <p className="mt-4">
              Every upload gets an automatic page-one preview. The remaining pages stay locked until
              payment clears, then your buyer downloads the original file, untouched.
            </p>
            <Bullets
              items={[
                'Guides, templates, spreadsheets, design files and ZIPs',
                'Preview made for you, or upload your own',
                'Download link only after confirmed payment',
              ]}
            />
          </div>
          <div className="panel card-lift p-6 shadow-hard">
            <p className="eyebrow flex flex-wrap justify-between gap-2">
              <span>PAGE 1</span>
              <span>VISIBLE TO EVERYONE</span>
            </p>
            <p className="mt-3 font-serif text-2xl font-bold">Brand Identity Workbook</p>
            {rule}
            {lines}
            <ul className="mt-6 space-y-3">
              {[2, 3, 4].map((page) => (
                <li
                  key={page}
                  className="flex min-h-12 items-center gap-3 rounded-sm border-2 border-dashed border-line-strong px-4 text-sm text-muted"
                >
                  <LockIcon className="shrink-0" width={16} height={16} />
                  Page {page} · unlocks after payment
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section id="sessions" className="scroll-mt-4 pb-16 md:pb-24">
        <div className={`${wrap} grid items-center gap-10 md:grid-cols-2`}>
          <div className="md:order-2">
            <Eyebrow>SESSION BOOKINGS</Eyebrow>
            <SectionTitle className="mt-4">Open a slot. Get booked. Get paid.</SectionTitle>
            <p className="mt-4">
              Set your times and your price. A buyer picks a slot, pays, and receives a private
              video link that works only around the session. No double bookings, ever.
            </p>
            <Bullets
              items={[
                'Each slot is held for 10 minutes during checkout',
                'Private room for you and one buyer, opens 10 minutes early',
                'Cancel a slot and the refund is flagged for you',
              ]}
            />
          </div>
          {/* A picture of the booking card: nothing in it can be focused or clicked. */}
          <div aria-hidden="true" className="panel card-lift p-6 shadow-hard-orange md:order-1">
            <p className="font-serif text-2xl font-bold">Pick a time</p>
            <p className="mt-1 text-sm text-muted">Strategy call · 45 min · times in IST</p>
            <div className="mt-5 grid grid-cols-3 gap-3">
              {SLOTS.map(([time, state]) => (
                <span
                  key={time}
                  className={`flex min-h-11 items-center justify-center rounded-sm border-2 font-bold ${SLOT_STYLE[state]}`}
                >
                  {time}
                </span>
              ))}
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t-2 border-line pt-5">
              <span className="font-serif text-3xl font-bold">₹1,500</span>
              <span className="inline-flex min-h-11 items-center rounded-sm border-2 border-teal bg-teal px-5 text-sm font-bold text-cream">
                Book and pay
              </span>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="cta-title" className="bg-orange py-16 md:py-20">
        <div className={`${wrap} flex flex-col items-start gap-5`}>
          <h2 id="cta-title" className="title-section">
            Ready to open your store?
          </h2>
          <p className="text-lg">Put your files and your free hours in one place.</p>
          <a href="#/start" className="btn btn-lg btn-teal">
            Start selling
          </a>
        </div>
      </section>
    </>
  );
}
