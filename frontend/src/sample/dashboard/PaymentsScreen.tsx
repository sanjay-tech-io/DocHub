import { useState } from 'react';
import { FilterPills, PageHeader, StatTile, StatusBadge } from './components.js';
import type { Order } from './sampleDashboard.js';
import { ordersNow, useDashboard } from './store.js';

const FILTERS = ['All', 'Paid', 'Refund due', 'Refunded'] as const;
type Filter = (typeof FILTERS)[number];
const COLUMNS = ['Date', 'Item', 'Buyer', 'Amount', 'Status'];

export function PaymentsScreen() {
  const [state, dispatch] = useDashboard();
  const [filter, setFilter] = useState<Filter>('All');
  const rows: Order[] = ordersNow(state).filter((o) => filter === 'All' || o.status === filter);

  return (
    <>
      <PageHeader
        title="Payments"
        subtitle="Every order for your products and sessions, with refunds that need your attention."
      />
      <section
        aria-labelledby="kyc"
        className="flex flex-wrap items-center justify-between gap-4 rounded-md border-2 border-teal bg-orange p-5"
      >
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="kyc" className="text-2xl">
            Finish KYC to receive payouts
          </h2>
          <p className="mt-1">
            Buyers can already pay you. Payouts to your bank start once KYC is complete.
          </p>
        </div>
        <button type="button" className="btn btn-lg btn-teal">
          Start KYC
        </button>
      </section>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-4">
        <StatTile label="Total earned" value="₹18,383" sub="Sample" fill="sand" />
        <StatTile label="Awaiting payout" value="₹18,383" sub="Until KYC is complete" fill="teal" />
        <StatTile label="Paid out" value="₹0" sub="No payouts yet" fill="paper" />
        <StatTile
          label="Refunds due"
          value={state.refunded ? '₹0' : '₹1,500'}
          sub={state.refunded ? 'All clear' : '1 order'}
          fill="orange"
        />
      </div>
      {!state.refunded && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border-2 border-dashed border-teal p-4">
          <p className="min-w-0 flex-1 basis-64">
            <strong>1 refund is due.</strong> A session was cancelled. Refund the buyer, then mark
            it here so your list stays accurate.
          </p>
          <button
            type="button"
            onClick={() => {
              dispatch({ type: 'refund' });
            }}
            className="btn btn-primary"
          >
            Mark refunded
          </button>
        </div>
      )}
      <FilterPills
        label="Filter orders"
        value={filter}
        onChange={setFilter}
        options={FILTERS.map((id) => ({ id, text: id }))}
      />
      {/* On a narrow screen the table scrolls inside this box, which the keyboard can reach. */}
      <div
        role="region"
        aria-label="Orders table"
        tabIndex={0}
        className="panel min-w-0 overflow-x-auto"
      >
        <table className="w-full min-w-[640px] text-left text-sm">
          <caption className="sr-only">Orders: date, item, buyer, amount and status</caption>
          <thead className="bg-teal text-cream">
            <tr>
              {COLUMNS.map((column) => (
                <th key={column} scope="col" className="px-4 py-3">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y-2 divide-line">
            {rows.map((order) => (
              <tr key={order.id}>
                <td className="px-4 py-3 whitespace-nowrap">{order.date}</td>
                <td className="px-4 py-3 font-bold">{order.item}</td>
                <td className="px-4 py-3">{order.buyer}</td>
                <td className="px-4 py-3 font-serif text-base font-bold">{order.amount}</td>
                <td className="px-4 py-3">
                  <StatusBadge status={order.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-4 text-sm">No orders with this status.</p>}
      </div>
      <p className="text-sm text-muted">
        Payment gateway and platform fees will be itemised here once pricing is set. Buyer emails
        are partly hidden.
      </p>
    </>
  );
}
