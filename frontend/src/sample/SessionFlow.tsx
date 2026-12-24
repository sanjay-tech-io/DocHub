import { useEffect, useRef } from 'react';
import type { Day } from './days.js';
import { aside, columns } from './Products.js';
import { SampleBuy } from './SampleBuy.js';
import { SESSIONS, SLOT_TIMES, type SampleSession } from './sampleStore.js';

export interface Choice {
  session: SampleSession | null;
  slot: { day: Day; time: string } | null;
}

const STEPS = ['Choose a session', 'Pick a time', 'Pay'];

function StepStrip({ current }: { current: number }) {
  return (
    <ol aria-label="Booking steps" className="mb-6 flex flex-wrap gap-2">
      {STEPS.map((label, index) => (
        <li
          key={label}
          {...(index === current ? { 'aria-current': 'step' as const } : {})}
          className={`flex min-h-11 items-center gap-2 rounded-sm border-2 px-3 text-sm font-bold ${
            index === current ? 'border-teal bg-teal text-cream' : 'border-line text-teal'
          }`}
        >
          <span>{index + 1}</span> <span>{label}</span>
          {index < current && (
            <>
              <svg
                viewBox="0 0 16 16"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                aria-hidden="true"
                focusable="false"
              >
                <path d="m3 8.5 3.5 3.5L13 4.5" />
              </svg>
              <span className="sr-only">(done)</span>
            </>
          )}
        </li>
      ))}
    </ol>
  );
}

/** Choose a session, pick a time, pay. The choice is kept by the storefront, above the tabs. */
export function SessionFlow({
  days,
  choice,
  onChange,
}: {
  days: Day[];
  choice: Choice;
  onChange: (choice: Choice) => void;
}) {
  const { session, slot } = choice;
  const summary = useRef<HTMLHeadingElement>(null);
  const cards = useRef(new Map<string, HTMLButtonElement>());
  // The pressed button disappears with its step, so the keyboard is moved on. Never on mount.
  const focusNext = useRef<(() => void) | null>(null);
  useEffect(() => {
    focusNext.current?.();
    focusNext.current = null;
  }, [session]);

  return (
    <>
      <StepStrip current={!session ? 0 : !slot ? 1 : 2} />
      <div className={columns}>
        {!session ? (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-6">
            {SESSIONS.map((item) => (
              <li key={item.id} className="panel card-lift flex flex-col gap-3 p-4">
                <h3 id={`session-${item.id}`} className="text-xl leading-tight">
                  {item.title}
                </h3>
                <p className="flex-1">{item.description}</p>
                <p className="text-sm text-muted">{item.duration} · private video room</p>
                <p className="font-serif text-2xl font-bold">{item.price}</p>
                <button
                  ref={(element) => {
                    if (element) cards.current.set(item.id, element);
                    else cards.current.delete(item.id);
                  }}
                  type="button"
                  aria-describedby={`session-${item.id}`}
                  onClick={() => {
                    focusNext.current = () => summary.current?.focus();
                    onChange({ session: item, slot: null });
                  }}
                  className="btn btn-teal"
                >
                  Choose this session
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div>
            <div className="panel flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <h3 ref={summary} tabIndex={-1} className="text-xl">
                  {session.title}
                </h3>
                <p className="text-sm text-muted">
                  {session.duration} · private video room · times in IST
                </p>
              </div>
              <p className="font-serif text-2xl font-bold">{session.price}</p>
              <button
                type="button"
                onClick={() => {
                  focusNext.current = () => cards.current.get(session.id)?.focus();
                  onChange({ session: null, slot: null });
                }}
                className="btn btn-secondary"
              >
                Change session
              </button>
            </div>
            <div className="mt-6 grid gap-6 md:grid-cols-3 md:gap-3 lg:gap-4">
              {days.map((day, dayIndex) => (
                <div key={day.key} role="group" aria-label={day.short}>
                  <p className="font-serif text-lg font-bold">{day.weekday}</p>
                  <p className="text-sm text-muted">{day.dateLine}</p>
                  <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-1">
                    {SLOT_TIMES.map((time, timeIndex) => {
                      const taken = session.taken[dayIndex]?.includes(timeIndex) ?? false;
                      const selected = slot?.day.key === day.key && slot.time === time;
                      return (
                        <button
                          key={time}
                          type="button"
                          disabled={taken}
                          aria-pressed={selected}
                          onClick={() => {
                            onChange({ session, slot: { day, time } });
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
        )}

        <section aria-label="Your booking" className={`${aside} shadow-hard-orange-lg`}>
          <p className="eyebrow">YOUR BOOKING</p>
          <div aria-live="polite">
            {session && <h3 className="mt-2 text-2xl">{session.title}</h3>}
            {session && slot ? (
              <div className="mt-4 rounded-sm bg-orange p-4">
                <p className="eyebrow">YOUR TIME</p>
                <p className="mt-1 font-serif text-xl font-bold">
                  {slot.day.short} · {slot.time} IST
                </p>
                <p className="text-sm font-bold">{session.duration}</p>
              </div>
            ) : (
              <p className="mt-4 rounded-sm border-2 border-dashed border-line-strong p-4 text-muted">
                {session
                  ? 'Choose a time on the left to continue.'
                  : 'Choose a session to continue.'}
              </p>
            )}
          </div>
          {session && slot && (
            <div className="mt-5">
              <p className="font-serif text-[32px] font-bold">{session.price}</p>
              <div className="mt-3">
                <SampleBuy
                  key={`${session.id} ${slot.day.key} ${slot.time}`}
                  label="Book and pay"
                  className="btn-teal"
                />
              </div>
              <p className="mt-3 text-sm text-muted">
                Your slot is held for 10 minutes while you pay. After payment you get a private
                video link by email. It works from 10 minutes before the start.
              </p>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
