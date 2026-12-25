export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const DAY_MINUTES = 24 * 60;

/** Times are stored in UTC. Days and clock times are shown in the owner's zone, IST, which has no clock changes. */
const IST_OFFSET = 330 * MINUTE;

const shifted = (at: Date) => new Date(at.getTime() + IST_OFFSET).toISOString();

/** The IST calendar day, such as `2026-12-25`. */
export const dayOf = (at: Date): string => shifted(at).slice(0, 10);

/** The moment an IST calendar day begins. */
export const startOfDay = (day: string): Date => new Date(Date.parse(`${day}T00:00:00Z`) - IST_OFFSET);

export const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/** `14:05` */
export const clockOf = (at: Date): string => shifted(at).slice(11, 16);

/** The start of the time slot that `now` falls in. Two runs in one slot get the same answer. */
export const slotOf = (now: Date, intervalMs: number): Date =>
  new Date(Math.floor(now.getTime() / intervalMs) * intervalMs);

export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  return `${Math.round(hours / 24)} days`;
}
