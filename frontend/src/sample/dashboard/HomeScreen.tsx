import { LinkChip, PageHeader, StatTile, StatusBadge } from './components.js';
import { CHECKLIST } from './sampleDashboard.js';
import { ordersNow, useDashboard } from './store.js';

function Checklist() {
  const [state, dispatch] = useDashboard();
  const done = state.checklist.filter(Boolean).length;
  return (
    <section aria-labelledby="ready" className="panel p-5 shadow-hard-orange">
      <h2 id="ready" className="text-2xl">
        Get your store ready
      </h2>
      <p className="mt-1 text-sm font-bold">
        {done} of {CHECKLIST.length} done
      </p>
      <div
        role="progressbar"
        aria-labelledby="ready"
        aria-valuemin={0}
        aria-valuemax={CHECKLIST.length}
        aria-valuenow={done}
        className="mt-2 h-4 rounded-sm border-2 border-teal bg-sand"
      >
        <div className="h-full bg-teal" style={{ width: `${(done / CHECKLIST.length) * 100}%` }} />
      </div>
      <ol className="mt-4 space-y-3">
        {CHECKLIST.map((item, index) => {
          const isDone = state.checklist[index] ?? false;
          return (
            <li
              key={item.title}
              className={`flex gap-3 rounded-sm border-2 border-teal p-3 ${isDone ? 'on-teal bg-teal text-cream' : ''}`}
            >
              <span
                aria-hidden="true"
                className={`flex size-8 shrink-0 items-center justify-center rounded-sm border-2 font-serif font-bold ${isDone ? 'border-cream' : 'border-teal'}`}
              >
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <h3 id={`step-${index}`} className="text-lg leading-tight">
                  {item.title}
                </h3>
                <p className="text-sm">{item.text}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <a href={item.href} className="btn btn-primary">
                    {item.action}
                  </a>
                  <button
                    type="button"
                    aria-pressed={isDone}
                    aria-describedby={`step-${index}`}
                    onClick={() => {
                      dispatch({ type: 'step', index });
                    }}
                    className={`btn ${isDone ? 'border-cream text-cream' : 'btn-secondary'}`}
                  >
                    {isDone ? 'Done' : 'Mark done'}
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function RecentOrders() {
  const [state] = useDashboard();
  return (
    <section aria-labelledby="recent" className="panel self-start p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 id="recent" className="text-2xl">
          Recent orders
        </h2>
        <a
          href="#/sample/dashboard/payments"
          className="inline-flex min-h-11 items-center font-bold underline"
        >
          See all
        </a>
      </div>
      <ul className="mt-2 divide-y-2 divide-line">
        {ordersNow(state)
          .slice(0, 5)
          .map((order) => (
            <li key={order.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <div className="min-w-0 flex-1 basis-40">
                <p className="font-bold">{order.item}</p>
                <p className="text-sm break-all text-muted">
                  {order.buyer} · {order.date}
                </p>
              </div>
              <span className="font-serif text-lg font-bold">{order.amount}</span>
              <StatusBadge status={order.status} />
            </li>
          ))}
      </ul>
    </section>
  );
}

export function HomeScreen() {
  return (
    <>
      <PageHeader
        title="Your store at a glance"
        subtitle="Last 30 days. Every figure in this mock is sample data."
      />
      <LinkChip />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-4">
        <StatTile label="Revenue" value="₹18,383" sub="Last 30 days · sample" fill="sand" />
        <StatTile label="Orders" value={20} sub="17 products · 3 sessions" fill="orange" />
        <StatTile label="Storefront views" value={412} sub="Last 30 days · sample" fill="teal" />
        <StatTile label="Conversion" value="4.9%" sub="Orders per view" fill="paper" />
      </div>
      <div className="grid gap-6 min-[900px]:grid-cols-[repeat(2,minmax(0,1fr))]">
        <Checklist />
        <RecentOrders />
      </div>
    </>
  );
}
