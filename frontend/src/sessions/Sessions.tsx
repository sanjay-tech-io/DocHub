import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Booking, JoinResponse } from '@docstore/shared';
import { ApiError, isUnreachable } from '../api.js';
import { Unreachable } from '../components/Unreachable.js';
import {
  createOrder,
  fetchBooking,
  fetchSlots,
  joinBooking,
  markPaidWithStub,
  newIdempotencyKey,
} from './api.js';
import { CallFrame } from './CallFrame.js';
import { formatIst, formatRupees, recallToken, rememberToken } from './format.js';

const message = (error: unknown): string =>
  error instanceof ApiError ? error.message : 'Something went wrong. Try again.';

/** Basic list of open slots with a booking form. Design comes later. */
export function Sessions() {
  const slots = useQuery({ queryKey: ['slots'], queryFn: ({ signal }) => fetchSlots(signal) });
  const [chosen, setChosen] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // One key per checkout: made when the form is first used, reused on every retry of it.
  const key = useRef<string | null>(null);

  async function submit(event: React.SyntheticEvent) {
    event.preventDefault();
    if (!chosen || busy) return;
    setBusy(true);
    setError('');
    key.current ??= newIdempotencyKey();
    try {
      const order = await createOrder(chosen, email, key.current);
      rememberToken(order.orderId, order.accessToken);
      window.location.hash = `#/booking/${order.orderId}`;
    } catch (caught) {
      setError(message(caught));
      // A refusal (slot taken, too soon) is final for this key; a lost connection is not.
      if (caught instanceof ApiError && caught.status !== 0) key.current = null;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h1>1-on-1 sessions</h1>
      {slots.isPending && <p role="status">Loading…</p>}
      {slots.isError &&
        (isUnreachable(slots.error) ? (
          <Unreachable onRetry={() => void slots.refetch()} />
        ) : (
          <p role="alert">The sessions could not be loaded.</p>
        ))}
      {slots.data?.items.length === 0 && <p>No open sessions right now.</p>}
      <ul>
        {slots.data?.items.map((slot) => (
          <li key={slot.id}>
            <strong>{slot.title}</strong> — {formatIst(slot.startsAt)}, {slot.durationMinutes} min,{' '}
            {formatRupees(slot.pricePaise)}{' '}
            <button
              type="button"
              onClick={() => {
                setChosen(slot.id);
                key.current = null;
              }}
            >
              Book
            </button>
            {slot.description && <p>{slot.description}</p>}
          </li>
        ))}
      </ul>
      {chosen && (
        <form onSubmit={(event) => void submit(event)}>
          <label>
            Your email{' '}
            <input
              type="email"
              required
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
              }}
            />
          </label>{' '}
          <button type="submit" disabled={busy}>
            {busy ? 'Holding…' : 'Hold this slot'}
          </button>
          <p>The slot is held for 10 minutes while you pay.</p>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
    </section>
  );
}

const STATE_TEXT: Record<Booking['state'], string> = {
  HELD: 'Slot held. Pay before the hold ends.',
  CONFIRMED: 'Confirmed.',
  EXPIRED: 'The hold ended and nothing was paid.',
  REFUND_DUE: 'Your payment arrived after the slot was gone. It will be refunded.',
  CANCELLED: 'The seller cancelled this session. You will be refunded.',
  REFUNDED: 'Refunded.',
};

/** Status of one booking, with the join button and the call. Token: header only, never the URL. */
export function BookingPage({
  orderId,
  fragmentToken,
}: {
  orderId: string;
  fragmentToken?: string;
}) {
  const [token] = useState(() => {
    if (fragmentToken) {
      rememberToken(orderId, fragmentToken);
      // Take the token out of the address bar and the history entry.
      history.replaceState(null, '', `#/booking/${orderId}`);
      return fragmentToken;
    }
    return recallToken(orderId);
  });
  const [call, setCall] = useState<JoinResponse | null>(null);
  const [error, setError] = useState('');

  const booking = useQuery({
    queryKey: ['booking', orderId],
    enabled: token !== null,
    queryFn: ({ signal }) => fetchBooking(orderId, token as string, signal),
    // Keep checking while payment or the room may still be settling; stop once final.
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return 3000;
      if (data.state === 'HELD') return 3000;
      if (data.state === 'CONFIRMED') return 5000;
      return false;
    },
  });

  if (!token) {
    return (
      <p role="alert">
        This browser does not have the access link for this booking. Open the link from your email.
      </p>
    );
  }
  if (booking.isPending) return <p role="status">Loading…</p>;
  // A poll that fails later keeps the booking on screen.
  if (!booking.data) {
    return isUnreachable(booking.error) ? (
      <Unreachable onRetry={() => void booking.refetch()} />
    ) : (
      <p role="alert">This booking could not be found.</p>
    );
  }
  const data = booking.data;

  async function join() {
    setError('');
    try {
      setCall(await joinBooking(orderId, token as string));
    } catch (caught) {
      setError(message(caught));
    }
  }

  return (
    <section>
      <h1>{data.slot.title}</h1>
      <p>
        {formatIst(data.slot.startsAt)} – {formatIst(data.slot.endsAt)} ({data.slot.durationMinutes}{' '}
        min), {formatRupees(data.amountPaise)}
      </p>
      <p role="status">{STATE_TEXT[data.state]}</p>
      {data.holdExpiresAt && <p>Held until {formatIst(data.holdExpiresAt)}.</p>}
      {data.state === 'HELD' && import.meta.env.DEV && (
        <button
          type="button"
          onClick={() => {
            void markPaidWithStub(orderId, token)
              .then(() => booking.refetch())
              .catch((caught: unknown) => {
                setError(message(caught));
              });
          }}
        >
          Test only: mark as paid
        </button>
      )}
      {data.state === 'CONFIRMED' && (
        <>
          <p>You can join from {formatIst(data.joinOpensAt)}.</p>
          <button type="button" disabled={!data.canJoinNow} onClick={() => void join()}>
            Join the call
          </button>
          {!data.roomReady && <p>Preparing the video room…</p>}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {call && <CallFrame roomUrl={call.roomUrl} token={call.token} />}
    </section>
  );
}
