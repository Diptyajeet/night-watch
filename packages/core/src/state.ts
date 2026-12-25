import { isSlow } from './incidents.ts';
import { formatDuration, MINUTE } from './time.ts';
import type { Outcome } from './types.ts';

export const SITE_STATES = ['up', 'slow', 'asleep', 'failing', 'down', 'paused', 'waiting'] as const;
export type SiteState = (typeof SITE_STATES)[number];

export interface StateFacts {
  paused: boolean;
  isDown: boolean;
  failStreak: number;
  slowMs: number;
  /** Newest first. */
  recent: { outcome: Outcome; totalMs: number }[];
}

export function siteState({ paused, isDown, failStreak, slowMs, recent }: StateFacts): SiteState {
  if (paused) return 'paused';
  if (isDown) return 'down';
  if (failStreak > 0) return 'failing';
  const known = recent.filter((r) => r.outcome !== 'unknown');
  if (!known.length) return 'waiting';
  if (known[0]!.outcome === 'asleep') return 'asleep';
  return isSlow(known.filter((r) => r.outcome === 'up').map((r) => r.totalMs), slowMs) ? 'slow' : 'up';
}

/** Checks run every five minutes, so three missed runs mean something is wrong with Night Watch. */
export const STALE_AFTER_MS = 16 * MINUTE;

const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

export interface Headline {
  text: string;
  tone: 'good' | 'bad' | 'unsure';
}

/** The one sentence at the top of the dashboard. */
export function headline(sites: { name: string; state: SiteState }[], checkerProblem: boolean, lastRunAgeMs: number | null): Headline {
  if (!sites.length) return { text: 'No sites to watch yet', tone: 'unsure' };
  if (checkerProblem) return { text: 'Night Watch itself has a problem', tone: 'bad' };
  if (lastRunAgeMs === null) return { text: 'Waiting for the first checks', tone: 'unsure' };
  if (lastRunAgeMs > STALE_AFTER_MS) return { text: `Nothing has been checked for ${formatDuration(lastRunAgeMs)}`, tone: 'bad' };

  const watched = sites.filter((s) => s.state !== 'paused');
  const named = (state: SiteState) => watched.filter((s) => s.state === state).map((s) => s.name);
  const down = named('down');
  if (down.length > 3) return { text: `${down.length} of ${watched.length} sites are down`, tone: 'bad' };
  if (down.length) return { text: `${list(down)} ${down.length === 1 ? 'is' : 'are'} down`, tone: 'bad' };
  const failing = named('failing');
  if (failing.length) return { text: `${failing.length > 3 ? `${failing.length} sites` : list(failing)} failed the last check`, tone: 'unsure' };
  if (!watched.length) return { text: 'Every site is paused', tone: 'unsure' };

  const waiting = named('waiting').length;
  const paused = sites.length - watched.length;
  const up = watched.length - waiting;
  if (!up) return { text: 'Waiting for the first checks', tone: 'unsure' };
  const rest = [paused ? `${paused} paused` : '', waiting ? `${waiting} not checked yet` : ''].filter(Boolean).join(', ');
  if (rest) return { text: `${up} ${up === 1 ? 'site is' : 'sites are'} up, ${rest}`, tone: 'good' };
  return { text: up === 1 ? `${watched[0]!.name} is up` : `All ${up} sites are up`, tone: 'good' };
}
