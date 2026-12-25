import { median } from './incidents.ts';
import type { Outcome } from './types.ts';

export interface DayTotals {
  checks: number;
  up: number;
  asleep: number;
  down: number;
  medianMs: number | null;
  slowestMs: number | null;
}

/** Checks that say nothing about the site (`unknown`) are left out completely. */
export function summariseDay(checks: { outcome: Outcome; totalMs: number }[]): DayTotals {
  const count = (outcome: Outcome) => checks.filter((c) => c.outcome === outcome).length;
  // A wake-up from sleep would hide the site's real speed, so only normal answers are timed.
  const times = checks.filter((c) => c.outcome === 'up').map((c) => c.totalMs);
  const [up, asleep, down] = [count('up'), count('asleep'), count('down')];
  return {
    checks: up + asleep + down,
    up,
    asleep,
    down,
    medianMs: median(times),
    slowestMs: times.length ? times.reduce((a, b) => Math.max(a, b), 0) : null,
  };
}

/** Share of checks that worked, from 0 to 1. `null` means no data, which is not the same as up. */
export function uptimeOf(days: Pick<DayTotals, 'checks' | 'down'>[]): number | null {
  const checks = days.reduce((sum, d) => sum + d.checks, 0);
  const down = days.reduce((sum, d) => sum + d.down, 0);
  return checks ? (checks - down) / checks : null;
}
