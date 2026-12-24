import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { STORE, type Status } from './sampleDashboard.js';

export function SampleBadge() {
  return (
    <span className="eyebrow inline-flex min-h-11 items-center rounded-sm border-2 border-dashed border-teal px-3 whitespace-nowrap">
      SAMPLE DATA
    </span>
  );
}

export function PageHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 flex-1 basis-64">
        <h1 className="leading-tight" style={{ fontSize: 'clamp(30px, 3.2vw, 40px)' }}>
          {title}
        </h1>
        <p className="mt-1 text-muted">{subtitle}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <SampleBadge />
        <a href="#/sample" className="btn btn-secondary">
          View storefront
        </a>
      </div>
    </header>
  );
}

const TILE_FILL = {
  sand: 'bg-sand text-teal',
  orange: 'bg-orange text-teal',
  teal: 'bg-teal text-cream',
  paper: 'bg-paper text-teal',
};

export function StatTile({
  label,
  value,
  sub,
  fill,
}: {
  label: string;
  value: string | number;
  sub?: string;
  fill: keyof typeof TILE_FILL;
}) {
  return (
    <div className={`rounded-md border-2 border-teal p-3 sm:p-4 ${TILE_FILL[fill]}`}>
      <p className="text-[13px] font-bold">{label}</p>
      <p className="font-serif text-[30px] leading-tight font-bold">{value}</p>
      {sub && <p className="text-xs">{sub}</p>}
    </div>
  );
}

const SOLID = 'border-teal bg-paper';
const WAITING = 'border-teal bg-orange';
const OFF = 'border-dashed border-teal';
const LIVE = 'border-teal bg-teal text-cream';
const BADGE: Record<Status, string> = {
  Paid: SOLID,
  Completed: SOLID,
  'Refund due': WAITING,
  Upcoming: WAITING,
  Refunded: OFF,
  Unpublished: OFF,
  Inactive: OFF,
  Cancelled: OFF,
  Published: LIVE,
  Active: LIVE,
  Draft: 'border-sand bg-sand',
};

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span
      className={`inline-block rounded-sm border-2 px-2.5 py-1.5 text-xs leading-none font-bold whitespace-nowrap ${BADGE[status]}`}
    >
      {status}
    </span>
  );
}

/** A button that only changes its own label. It does not touch the clipboard: the domain is a placeholder. */
export function CopyButton() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        setCopied(true);
      }}
      className="btn btn-secondary"
    >
      {copied ? 'Copied' : 'Copy link'}
    </button>
  );
}

export function LinkChip() {
  return (
    <div className="panel flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="min-w-0">
        <p className="eyebrow">YOUR STOREFRONT LINK (EXAMPLE)</p>
        <p className="mt-1 font-bold break-all">
          {STORE.domain}/{STORE.slug}
        </p>
      </div>
      <CopyButton />
    </div>
  );
}

const choice = (on: boolean) =>
  `min-h-11 cursor-pointer rounded-sm border-2 border-teal px-4 text-sm font-bold ${on ? 'bg-teal text-cream' : 'text-teal'}`;

export function FilterPills<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; text: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => {
            onChange(option.id);
          }}
          className={choice(value === option.id)}
        >
          {option.text}
        </button>
      ))}
    </div>
  );
}

/** The ARIA tab pattern: one tab stop, arrow keys, Home and End. All panels stay mounted. */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: readonly { id: T; text: string; panel: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const count = tabs.length;
    const moves: Partial<Record<string, number>> = {
      ArrowRight: (index + 1) % count,
      ArrowLeft: (index + count - 1) % count,
      Home: 0,
      End: count - 1,
    };
    const next = moves[event.key];
    const target = next === undefined ? undefined : tabs[next];
    if (next === undefined || !target) return;
    event.preventDefault();
    onChange(target.id);
    buttons.current[next]?.focus();
  };

  return (
    <>
      <div role="tablist" aria-label={label} className="flex flex-wrap gap-2">
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-controls={`panel-${tab.id}`}
            aria-selected={value === tab.id}
            tabIndex={value === tab.id ? 0 : -1}
            onClick={() => {
              onChange(tab.id);
            }}
            onKeyDown={(event) => {
              onKeyDown(event, index);
            }}
            className={choice(value === tab.id)}
          >
            {tab.text}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`panel-${tab.id}`}
          aria-labelledby={`tab-${tab.id}`}
          hidden={value !== tab.id}
          className="flex flex-col gap-4"
        >
          {tab.panel}
        </div>
      ))}
    </>
  );
}

/** A drawing of a browser window around a preview. */
export function BrowserFrame({ url, children }: { url: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-md border-2 border-teal bg-cream text-teal">
      <div className="flex items-center gap-2 border-b-2 border-teal p-3">
        <span aria-hidden="true" className="flex gap-1">
          <span className="size-2.5 bg-teal" />
          <span className="size-2.5 bg-orange" />
          <span className="size-2.5 bg-sand" />
        </span>
        <span className="min-w-0 flex-1 truncate rounded-sm bg-paper px-2 py-1 text-xs">{url}</span>
      </div>
      {children}
    </div>
  );
}
