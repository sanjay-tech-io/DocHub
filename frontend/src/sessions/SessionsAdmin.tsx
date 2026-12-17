import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminSession, ApiError } from '../api.js';
import { CallFrame } from './CallFrame.js';
import {
  sellerAckAlert,
  sellerAlerts,
  sellerBookings,
  sellerCancelSlot,
  sellerCreateSlot,
  sellerJoin,
  sellerRefundsDue,
  sellerRetryRoom,
  sellerSlots,
} from './api.js';
import { formatIst, formatRupees, istInputToIso } from './format.js';
import type { JoinResponse } from '@docstore/shared';

const message = (error: unknown): string =>
  error instanceof ApiError ? error.message : 'Something went wrong.';

/** Basic seller page for sessions: slots, bookings, refunds due, alerts. Design comes later. */
export default function SessionsAdmin() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: ['seller'] });
  const signedIn = useQuery({
    queryKey: ['seller', 'session'],
    retry: false,
    queryFn: async () => {
      try {
        await adminSession();
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return false;
        throw error;
      }
    },
  });
  const enabled = signedIn.data === true;
  const slots = useQuery({ queryKey: ['seller', 'slots'], queryFn: sellerSlots, enabled });
  const bookings = useQuery({
    queryKey: ['seller', 'bookings'],
    queryFn: () => sellerBookings('upcoming'),
    enabled,
  });
  const refunds = useQuery({ queryKey: ['seller', 'refunds'], queryFn: sellerRefundsDue, enabled });
  const alerts = useQuery({ queryKey: ['seller', 'alerts'], queryFn: sellerAlerts, enabled });

  const [form, setForm] = useState({
    title: '',
    description: '',
    start: '',
    minutes: '30',
    rupees: '500',
  });
  const [call, setCall] = useState<JoinResponse | null>(null);
  const [note, setNote] = useState('');

  const create = useMutation({
    mutationFn: () =>
      sellerCreateSlot({
        title: form.title,
        description: form.description,
        startsAt: istInputToIso(form.start),
        durationMinutes: Number(form.minutes),
        pricePaise: Math.round(Number(form.rupees) * 100),
      }),
    onSuccess: () => {
      setNote('Slot created.');
      void refresh();
    },
    onError: (error) => {
      setNote(message(error));
    },
  });

  if (signedIn.isPending) return <p role="status">Loading…</p>;
  if (!signedIn.data) {
    return (
      <p role="alert">
        Sign in first at <a href="#/admin">the seller page</a>, then come back here.
      </p>
    );
  }

  async function act(run: () => Promise<unknown>) {
    setNote('');
    try {
      await run();
      await refresh();
    } catch (error) {
      setNote(message(error));
    }
  }

  return (
    <section>
      <h1>Sessions (seller)</h1>
      <p>
        <a href="#/admin">Documents</a>
      </p>
      {note && <p role="status">{note}</p>}

      <h2>Refunds you still have to make</h2>
      {refunds.data?.items.length === 0 && <p>None.</p>}
      {refunds.data && refunds.data.items.length > 0 && (
        <>
          <p role="alert">
            <strong>
              {refunds.data.items.length} refund(s), {formatRupees(refunds.data.totalPaise)} in
              total. Refund each in the Razorpay dashboard; a row disappears once the refund is
              recorded.
            </strong>
          </p>
          <ul>
            {refunds.data.items.map((item) => (
              <li key={item.paymentId}>
                {item.buyerEmail} — {formatRupees(item.amountPaise)} — {item.reason}
                {item.slotTitle && ` — ${item.slotTitle}`}
                {item.slotStartsAt && ` (${formatIst(item.slotStartsAt)})`}
              </li>
            ))}
          </ul>
        </>
      )}

      <h2>Alerts</h2>
      {alerts.data?.items.length === 0 && <p>None.</p>}
      <ul>
        {alerts.data?.items.map((alert) => (
          <li key={alert.id}>
            {formatIst(alert.createdAt)} — {alert.message}{' '}
            <button type="button" onClick={() => void act(() => sellerAckAlert(alert.id))}>
              Dismiss
            </button>
          </li>
        ))}
      </ul>

      <h2>New slot (times in India time)</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate();
        }}
      >
        <input
          required
          placeholder="Title"
          value={form.title}
          onChange={(e) => {
            setForm({ ...form, title: e.target.value });
          }}
        />{' '}
        <input
          placeholder="Description"
          value={form.description}
          onChange={(e) => {
            setForm({ ...form, description: e.target.value });
          }}
        />{' '}
        <input
          required
          type="datetime-local"
          value={form.start}
          onChange={(e) => {
            setForm({ ...form, start: e.target.value });
          }}
        />{' '}
        <input
          required
          type="number"
          min={15}
          max={180}
          value={form.minutes}
          onChange={(e) => {
            setForm({ ...form, minutes: e.target.value });
          }}
        />{' '}
        min{' '}
        <input
          required
          type="number"
          min={1}
          step="0.01"
          value={form.rupees}
          onChange={(e) => {
            setForm({ ...form, rupees: e.target.value });
          }}
        />{' '}
        ₹ <button type="submit">Create</button>
      </form>

      <h2>Slots</h2>
      <ul>
        {slots.data?.items.map((slot) => (
          <li key={slot.id}>
            {slot.title} — {formatIst(slot.startsAt)} — {slot.durationMinutes} min —{' '}
            {formatRupees(slot.pricePaise)} — {slot.status}
            {slot.booking && ` — ${slot.booking}`}{' '}
            {slot.status === 'OPEN' && (
              <button
                type="button"
                onClick={() => {
                  if (!window.confirm('Cancel this slot? A paid booking will need a refund.'))
                    return;
                  void act(async () => {
                    const result = await sellerCancelSlot(slot.id, '');
                    if (result.refundsDue > 0) {
                      setNote(
                        `Cancelled. ${String(result.refundsDue)} refund(s) are listed above.`,
                      );
                    }
                  });
                }}
              >
                Cancel
              </button>
            )}
          </li>
        ))}
      </ul>

      <h2>Upcoming bookings</h2>
      <ul>
        {bookings.data?.items.map((booking) => (
          <li key={booking.orderId}>
            {formatIst(booking.slot.startsAt)} — {booking.slot.title} — {booking.buyerEmail} —{' '}
            {booking.state} — room {booking.roomStatus ?? 'none'}{' '}
            <button
              type="button"
              onClick={() =>
                void act(async () => {
                  setCall(await sellerJoin(booking.orderId));
                })
              }
            >
              Join
            </button>{' '}
            {booking.roomStatus === 'FAILED' && (
              <button
                type="button"
                onClick={() => void act(() => sellerRetryRoom(booking.orderId))}
              >
                Retry room
              </button>
            )}
          </li>
        ))}
      </ul>
      {call && <CallFrame roomUrl={call.roomUrl} token={call.token} />}
    </section>
  );
}
