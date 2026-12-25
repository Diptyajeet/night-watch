import { clockOf, formatDuration, HOUR, MINUTE } from './time.ts';
import type { AlertKind, FailureType } from './types.ts';

export const MAX_ALERTS_PER_HOUR = 10;
/** Error alerts stop a little earlier, so a burst of them cannot hold back "site down". */
export const MAX_ERROR_ALERTS_PER_HOUR = 7;
/** After this many failed tries on Telegram, Discord is used too. */
export const TELEGRAM_TRIES = 3;
export const MAX_TRIES = 12;

export interface QuietHours {
  /** `23:00`, in IST. Null means quiet hours are off. */
  from: string | null;
  to: string | null;
  letDownThrough: boolean;
}

const isErrorAlert = (kind: AlertKind) => kind === 'new_error' || kind === 'error_back';

/** Null means send now. A date means hold it, and mention it in one summary then. */
export function holdUntil(kind: AlertKind, now: Date, sentLastHour: Date[], quiet: QuietHours): Date | null {
  if (kind === 'test') return null;
  const quietEnd = quietUntil(now, quiet);
  if (quietEnd && !(quiet.letDownThrough && (kind === 'down' || kind === 'checker_problem'))) return quietEnd;

  const limit = isErrorAlert(kind) ? MAX_ERROR_ALERTS_PER_HOUR : MAX_ALERTS_PER_HOUR;
  if (sentLastHour.length < limit) return null;
  const oldestFirst = sentLastHour.map((d) => d.getTime()).sort((a, b) => a - b);
  // Wait until enough of the last hour's messages are more than an hour old.
  return new Date(oldestFirst[oldestFirst.length - limit]! + HOUR + 1000);
}

export function quietUntil(now: Date, { from, to }: Pick<QuietHours, 'from' | 'to'>): Date | null {
  if (!from || !to || from === to) return null;
  const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
  const current = minutes(clockOf(now));
  const sinceStart = (current - minutes(from) + 1440) % 1440;
  const length = (minutes(to) - minutes(from) + 1440) % 1440;
  if (sinceStart >= length) return null;
  const startOfMinute = Math.floor(now.getTime() / MINUTE) * MINUTE;
  return new Date(startOfMinute + (length - sinceStart) * MINUTE);
}

/** Growing gaps: 30 seconds, 1, 2, 4, 8 minutes, then every 15, the longest delay SQS allows. */
export const retryDelayMs = (tries: number): number => Math.min(30_000 * 2 ** (tries - 1), 15 * MINUTE);

const TIMES = ['', 'once', 'twice', 'three times'];
const times = (n: number) => TIMES[n] ?? `${n} times`;

/** What a failed check saw, in plain words. */
export function describeFailure(type: FailureType | null, statusCode: number | null, detail: string | null): string {
  switch (type) {
    case 'status':
      return statusCode && statusCode >= 400 ? `Answered ${statusCode}` : (detail ?? 'Gave a wrong answer');
    case 'dns':
      return 'The name could not be found';
    case 'connect':
      return detail ?? 'Could not connect';
    case 'tls':
      return 'The secure connection failed';
    case 'timeout':
      return 'Took too long to answer';
    case 'content':
      return 'The page did not contain the expected text';
    default:
      return 'Failed';
  }
}

export const alertText = {
  down: (site: string, saw: string, failures: number, since: Date, link: string) =>
    `DOWN: ${site}\n${saw} ${times(failures)} since ${clockOf(since)} IST.\nOpen: ${link}`,
  recovered: (site: string, lastedMs: number, link: string) =>
    `UP AGAIN: ${site}\nIt was down for ${formatDuration(lastedMs)}.\nOpen: ${link}`,
  checkerProblem: (sites: number, since: Date, link: string) =>
    `CHECKER PROBLEM\nAll ${sites} sites failed at ${clockOf(since)} IST. Night Watch or its network is the likely cause, not your sites.\nOpen: ${link}`,
  checkerRecovered: (lastedMs: number, link: string) =>
    `CHECKER WORKING AGAIN\nThe problem lasted ${formatDuration(lastedMs)}. Checks in that time are not counted.\nOpen: ${link}`,
  newError: (site: string, title: string, link: string) => `NEW ERROR: ${site}\n${title}\nOpen: ${link}`,
  errorBack: (site: string, title: string, link: string) =>
    `ERROR CAME BACK: ${site}\n${title}\nYou had marked this as resolved.\nOpen: ${link}`,
  certificate: (site: string, expiresAt: Date, daysLeft: number, link: string) =>
    `CERTIFICATE ENDS SOON: ${site}\nIt stops working in ${daysLeft} day${daysLeft === 1 ? '' : 's'}, on ${expiresAt.toISOString().slice(0, 10)}.\nOpen: ${link}`,
  test: (link: string) => `TEST\nNight Watch can reach you.\nOpen: ${link}`,
  summary: (heldTexts: string[], link: string) => {
    const shown = heldTexts.slice(0, 15).map((t) => `- ${t.split('\n', 1)[0]}`);
    const more = heldTexts.length - shown.length;
    return [
      `SUMMARY: ${heldTexts.length} message${heldTexts.length === 1 ? ' was' : 's were'} held back`,
      ...shown,
      ...(more > 0 ? [`- and ${more} more`] : []),
      `Open: ${link}`,
    ].join('\n');
  },
};
