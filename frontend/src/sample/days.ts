const ZONE = 'Asia/Kolkata';

export interface Day {
  /** 2026-12-23 */
  key: string;
  /** Wednesday */
  weekday: string;
  /** 23 December */
  dateLine: string;
  /** Wed, 23 Dec */
  short: string;
}

/** The days after today as they are in India, so the sample never goes stale. */
export function upcomingDays(now: Date, count = 3): Day[] {
  const today = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: ZONE,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    })
      .formatToParts(now)
      .map((part) => [part.type, Number(part.value)]),
  ) as { year: number; month: number; day: number };

  return Array.from({ length: count }, (_, index) => {
    // A calendar date held at noon UTC and read back in UTC cannot slip to another day.
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + index + 1, 12));
    const part = (options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options }).format(date);
    const day = date.getUTCDate();
    return {
      key: date.toISOString().slice(0, 10),
      weekday: part({ weekday: 'long' }),
      dateLine: `${day} ${part({ month: 'long' })}`,
      short: `${part({ weekday: 'short' })}, ${day} ${part({ month: 'short' })}`,
    };
  });
}
