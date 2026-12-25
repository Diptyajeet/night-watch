import { clockOf, dayOf, formatDuration } from '@nw/core';

const dayFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });

export const clock = (at: string | Date) => clockOf(new Date(at));
export const day = (at: string | Date) => dayFormat.format(new Date(at));

/** `14:05` today, `25 Dec 14:05` on other days. All times are IST. */
export function when(at: string | Date, now = new Date()): string {
  const date = new Date(at);
  return dayOf(date) === dayOf(now) ? clock(date) : `${day(date)} ${clock(date)}`;
}
export const ago = (at: string | Date) => `${formatDuration(Date.now() - new Date(at).getTime())} ago`;
export const ms = (value: number) => (value < 1000 ? `${value} ms` : `${(value / 1000).toFixed(value < 9950 ? 1 : 0)} s`);

/** Rounds down, so that 99.96% never reads as a perfect 100%. */
export function percent(share: number | null): string {
  if (share === null) return 'no data';
  if (share === 1) return '100%';
  return `${(Math.floor(share * 1000) / 10).toFixed(1)}%`;
}
export const every = (minutes: number) => ({ 5: 'every 5 minutes', 15: 'every 15 minutes', 60: 'every hour', 1440: 'once a day' })[minutes] ?? `every ${minutes} minutes`;
export { formatDuration };
