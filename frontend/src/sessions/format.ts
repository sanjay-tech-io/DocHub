/** All times are stored in UTC and shown in India time. */
const zone = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  dateStyle: 'medium',
  timeStyle: 'short',
});

export const formatIst = (iso: string): string => `${zone.format(new Date(iso))} IST`;
export const formatRupees = (paise: number): string => `₹${(paise / 100).toFixed(2)}`;

/** The browser's datetime-local value (a wall-clock time in India) as a UTC ISO string. */
export function istInputToIso(value: string): string {
  return new Date(`${value}:00+05:30`).toISOString();
}

/**
 * Where the buyer's order token is kept. The token may arrive in the URL fragment (emailed
 * link: #/booking/<order>/<token>); it is moved to sessionStorage and removed from the address bar
 * at once. Fragments are never sent to a server and never reach logs.
 */
export function rememberToken(orderId: string, token: string): void {
  sessionStorage.setItem(`order-token:${orderId}`, token);
}
export const recallToken = (orderId: string): string | null =>
  sessionStorage.getItem(`order-token:${orderId}`);
