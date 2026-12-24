import { useEffect, useState } from 'react';
import { queryOf } from '../../router.js';
import {
  CopyButton,
  FilterPills,
  LinkChip,
  PageHeader,
  StatTile,
  StatusBadge,
  Tabs,
} from './components.js';
import { BOOKINGS, REFUND_ORDER, SESSION_TYPES, WEEK, type Booking } from './sampleDashboard.js';
import { useDashboard } from './store.js';

const TABS = ['bookings', 'sessions', 'availability'] as const;
type TabId = (typeof TABS)[number];

const tabFromAddress = (): TabId => {
  const asked = queryOf(window.location.hash).get('tab');
  return TABS.find((tab) => tab === asked) ?? 'bookings';
};

const STATES: readonly Booking['state'][] = ['Upcoming', 'Completed', 'Cancelled'];

function BookingList() {
  const [{ refunded }, dispatch] = useDashboard();
  const [filter, setFilter] = useState<Booking['state']>('Upcoming');
  return (
    <>
      <FilterPills
        label="Filter bookings"
        value={filter}
        onChange={setFilter}
        options={STATES.map((state) => ({
          id: state,
          text: `${state} (${BOOKINGS.filter((b) => b.state === state).length})`,
        }))}
      />
      <ul aria-label="Bookings" className="space-y-3">
        {BOOKINGS.filter((booking) => booking.state === filter).map((booking) => {
          const owesRefund = booking.id === REFUND_ORDER;
          return (
            <li key={booking.id} className="panel flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1 basis-52">
                <h2 className="text-xl leading-tight">{booking.title}</h2>
                <p className="text-sm break-words text-muted">{booking.when}</p>
                <p className="mt-1 text-sm">
                  {owesRefund && refunded ? 'Refund marked as done.' : booking.note}
                </p>
              </div>
              <span className="font-serif text-xl font-bold">{booking.amount}</span>
              <StatusBadge
                status={owesRefund ? (refunded ? 'Refunded' : 'Refund due') : booking.state}
              />
              {owesRefund && !refunded && (
                <button
                  type="button"
                  onClick={() => {
                    dispatch({ type: 'refund' });
                  }}
                  className="btn btn-primary"
                >
                  Mark refunded
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function SessionList() {
  const [{ activeSessions }, dispatch] = useDashboard();
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl">All sessions ({SESSION_TYPES.length})</h2>
        <button type="button" className="btn btn-teal">
          New session
        </button>
      </div>
      <ul aria-label="Sessions" className="space-y-3">
        {SESSION_TYPES.map((session) => {
          const active = activeSessions[session.id] ?? false;
          return (
            <li key={session.id} className="panel flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1 basis-40">
                <h3 id={`session-${session.id}`} className="text-xl leading-tight">
                  {session.title}
                </h3>
                <p className="text-sm text-muted">{session.details}</p>
              </div>
              <StatusBadge status={active ? 'Active' : 'Inactive'} />
              <button
                type="button"
                aria-describedby={`session-${session.id}`}
                onClick={() => {
                  dispatch({ type: 'session', id: session.id });
                }}
                className="btn btn-secondary"
              >
                {active ? 'Turn off' : 'Turn on'}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Availability() {
  const [{ openDays }, dispatch] = useDashboard();
  return (
    <>
      <ul aria-label="Weekly hours" className="panel divide-y-2 divide-line px-4">
        {WEEK.map((entry, index) => {
          const open = openDays[index] ?? false;
          return (
            <li key={entry.day} className="flex flex-wrap items-center gap-3 py-3">
              <h2 id={`day-${entry.day}`} className="w-32 text-lg">
                {entry.day}
              </h2>
              <p className="min-w-0 flex-1">{open ? entry.hours : 'Not available'}</p>
              <button
                type="button"
                aria-pressed={open}
                aria-describedby={`day-${entry.day}`}
                onClick={() => {
                  dispatch({ type: 'day', index });
                }}
                className={`min-h-11 w-24 cursor-pointer rounded-sm border-2 border-teal text-sm font-bold ${open ? 'bg-teal text-cream' : ''}`}
              >
                {open ? 'Open' : 'Closed'}
              </button>
            </li>
          );
        })}
      </ul>
      <ul className="flex flex-wrap gap-2 text-sm font-bold">
        {['Session length 45 min', '15 min between sessions', 'Time zone Asia/Kolkata (IST)'].map(
          (text) => (
            <li key={text} className="rounded-sm border-2 border-teal px-3 py-2">
              {text}
            </li>
          ),
        )}
      </ul>
      <p>
        A slot is held for 10 minutes while a buyer pays, so two people can never book the same
        time.
      </p>
    </>
  );
}

export function BookingsScreen() {
  const [tab, setTab] = useState<TabId>(tabFromAddress);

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
    window.history.replaceState(null, '', `#/sample/dashboard/bookings?tab=${id}`);
  };

  return (
    <>
      <PageHeader
        title="Bookings"
        subtitle="Paid 1-on-1 sessions with a private video room for you and one buyer."
      />
      <div className="grid items-start gap-6 min-[900px]:grid-cols-[minmax(300px,1fr)_minmax(0,340px)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Tabs
            label="Bookings views"
            value={tab}
            onChange={select}
            tabs={[
              { id: 'bookings', text: 'Bookings', panel: <BookingList /> },
              { id: 'sessions', text: 'Sessions', panel: <SessionList /> },
              { id: 'availability', text: 'Availability', panel: <Availability /> },
            ]}
          />
        </div>
        <aside aria-label="Booking summary" className="flex min-w-0 flex-col gap-4">
          <LinkChip />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-4">
            <StatTile label="Paid bookings" value={3} fill="sand" />
            <StatTile label="Amount earned" value="₹4,500" fill="orange" />
            <StatTile label="Page views" value={96} sub="Last 30 days" fill="teal" />
            <StatTile label="Conversion" value="3.1%" sub="Bookings per view" fill="paper" />
          </div>
          <section aria-labelledby="share" className="panel p-5 shadow-hard-orange">
            <h2 id="share" className="text-xl">
              Share your booking page
            </h2>
            <p className="mt-2 mb-4 text-sm">
              Send buyers straight to your sessions. They pick a time, pay, and get a private link
              by email.
            </p>
            <CopyButton />
          </section>
        </aside>
      </div>
    </>
  );
}
