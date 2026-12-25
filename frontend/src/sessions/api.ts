// Types only: importing a value from @docstore/shared would pull zod into the browser bundle.
import type {
  AdminBookingList,
  AdminSlot,
  AdminSlotList,
  Booking,
  CreatedSessionOrder,
  JoinResponse,
  RefundDueList,
  SellerAlertList,
  SlotList,
} from '@docstore/shared';
import { adminJson, API_URL, ApiError, failure, timeout } from '../api.js';
import { apiFetch } from '../wake.js';

// These calls are for the basic test pages. They check only that an object came back; the
// design phase should add the same field-by-field guards the document calls have.
async function read<T>(response: Response): Promise<T> {
  if (!response.ok) throw await failure(response);
  const body: unknown = await response.json();
  if (typeof body !== 'object' || body === null) {
    throw new ApiError(502, 'BAD_RESPONSE', 'The server sent an unexpected answer.');
  }
  return body as T;
}

export const fetchSlots = async (signal: AbortSignal, cursor?: string): Promise<SlotList> =>
  read(
    await apiFetch(
      `${API_URL}/sessions/slots${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
      {
        signal: timeout(signal),
      },
    ),
  );

/**
 * The key is made once per checkout, by the browser, and sent again unchanged on every retry,
 * so a double click or a lost answer cannot make two orders.
 */
export const newIdempotencyKey = (): string => crypto.randomUUID();

export const createOrder = async (
  slotId: string,
  email: string,
  idempotencyKey: string,
): Promise<CreatedSessionOrder> =>
  read(
    await apiFetch(`${API_URL}/sessions/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify({ slotId, email }),
      signal: timeout(),
    }),
  );

// The access token goes in a header, never in the URL.
const tokenHeader = (token: string) => ({ 'x-order-token': token });

export const fetchBooking = async (
  orderId: string,
  token: string,
  signal: AbortSignal,
): Promise<Booking> =>
  read(
    await apiFetch(`${API_URL}/sessions/orders/${orderId}`, {
      headers: tokenHeader(token),
      signal: timeout(signal),
    }),
  );

export const joinBooking = async (orderId: string, token: string): Promise<JoinResponse> =>
  read(
    await apiFetch(`${API_URL}/sessions/orders/${orderId}/join`, {
      method: 'POST',
      headers: tokenHeader(token),
      signal: timeout(),
    }),
  );

/** Test stub only: the server has this route only when DEV_PAYMENT_STUB is on. */
export const markPaidWithStub = async (orderId: string, token: string): Promise<void> => {
  await read(
    await apiFetch(`${API_URL}/dev/orders/${orderId}/mark-paid`, {
      method: 'POST',
      headers: tokenHeader(token),
      signal: timeout(),
    }),
  );
};

// --- Seller ------------------------------------------------------------------------------

export const sellerSlots = () => adminJson<AdminSlotList>('/slots?limit=60');
export const sellerCreateSlot = (body: {
  title: string;
  description: string;
  startsAt: string;
  durationMinutes: number;
  pricePaise: number;
}) => adminJson<AdminSlot>('/slots', { method: 'POST', body: JSON.stringify(body) });
export const sellerCancelSlot = (id: string, reason: string) =>
  adminJson<AdminSlot & { refundsDue: number }>(`/slots/${id}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
export const sellerBookings = (when: 'upcoming' | 'past') =>
  adminJson<AdminBookingList>(`/bookings?when=${when}&limit=50`);
export const sellerJoin = (orderId: string) =>
  adminJson<JoinResponse>(`/bookings/${orderId}/join`, { method: 'POST' });
export const sellerRetryRoom = (orderId: string) =>
  adminJson<undefined>(`/bookings/${orderId}/retry-room`, { method: 'POST' });
export const sellerRefundsDue = () => adminJson<RefundDueList>('/refunds-due');
export const sellerAlerts = () => adminJson<SellerAlertList>('/alerts');
export const sellerAckAlert = (id: string) =>
  adminJson<undefined>(`/alerts/${id}/ack`, { method: 'POST' });
