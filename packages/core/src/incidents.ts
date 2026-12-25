import { DAY_MINUTES } from './time.ts';

/** Everything the rules need to remember about a site between checks. */
export interface Health {
  failStreak: number;
  okStreak: number;
  /** When the current streak, good or bad, began. */
  streakSince: Date | null;
  /** True while an incident is open. */
  isDown: boolean;
}

export const NEW_HEALTH: Health = { failStreak: 0, okStreak: 0, streakSince: null, isDown: false };

export interface Rule {
  downAfter: number;
  recoverAfter: number;
  /** Extra tries inside one run, before the check counts as failed. */
  retries: number;
  retryDelayMinutes: number;
}

/** A site checked once a day cannot wait three days, so it is retried harder and judged on one check. */
export const ruleFor = (intervalMinutes: number): Rule =>
  isDaily(intervalMinutes)
    ? { downAfter: 1, recoverAfter: 1, retries: 2, retryDelayMinutes: 1 }
    : { downAfter: 3, recoverAfter: 2, retries: 1, retryDelayMinutes: 1 / 3 };

export const isDaily = (intervalMinutes: number): boolean => intervalMinutes >= DAY_MINUTES;

export type IncidentEvent = { type: 'opened'; startedAt: Date } | { type: 'closed'; endedAt: Date } | null;

/** Adds one check to a site's health and says whether an incident opens or closes. */
export function applyCheck(health: Health, good: boolean, at: Date, rule: Rule): { health: Health; event: IncidentEvent } {
  const failStreak = good ? 0 : health.failStreak + 1;
  const okStreak = good ? health.okStreak + 1 : 0;
  const continues = good ? health.okStreak > 0 : health.failStreak > 0;
  const streakSince = continues && health.streakSince ? health.streakSince : at;

  if (!health.isDown && failStreak >= rule.downAfter)
    return { health: { failStreak, okStreak, streakSince, isDown: true }, event: { type: 'opened', startedAt: streakSince } };
  if (health.isDown && okStreak >= rule.recoverAfter)
    return { health: { failStreak, okStreak, streakSince, isDown: false }, event: { type: 'closed', endedAt: streakSince } };
  return { health: { failStreak, okStreak, streakSince, isDown: health.isDown }, event: null };
}

/**
 * When everything fails at once, the checker is the likely cause. Three sites is the least that
 * makes this a fair guess, and at least two must be newly failing: a lone new failure beside
 * sites that were already down is probably real.
 */
export function looksLikeCheckerProblem(checks: { good: boolean; alreadyDown: boolean }[]): boolean {
  return checks.length >= 3 && checks.every((c) => !c.good) && checks.filter((c) => !c.alreadyDown).length >= 2;
}

/** Slow is shown on the dashboard. It never opens an incident. */
export function isSlow(recentMs: number[], limitMs: number): boolean {
  const last = recentMs.slice(0, 6);
  return last.length === 6 && (median(last) ?? 0) > limitMs;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}
