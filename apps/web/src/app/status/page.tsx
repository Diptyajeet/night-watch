import type { SiteState } from '@nw/core';
import type { Metadata } from 'next';
import { StateMark } from '@/components/state';
import { badCells, monthCells, Strip } from '@/components/strip';
import { ago } from '@/lib/format';
import type { Answer } from '@/lib/types';

export const metadata: Metadata = { title: 'Status', description: 'The current state of each site and its last 90 days.' };

/** Visitors do not need the finer states. A check that failed once is not yet news. */
const PUBLIC_STATE: Record<SiteState, { state: SiteState; word: string }> = {
  up: { state: 'up', word: 'Up' },
  slow: { state: 'slow', word: 'Slow' },
  asleep: { state: 'asleep', word: 'Asleep, wakes when opened' },
  failing: { state: 'up', word: 'Up' },
  down: { state: 'down', word: 'Down' },
  paused: { state: 'paused', word: 'Planned pause' },
  waiting: { state: 'waiting', word: 'Not checked yet' },
};

export default async function StatusPage() {
  // No cookie is sent and no sign-in is needed. Everyone shares one copy for a minute.
  const response = await fetch(`${process.env.API_URL ?? 'http://localhost:4100'}/status`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
  const view = response?.ok ? ((await response.json()) as Answer<'/status'>) : null;
  if (!view)
    return <main className="mx-auto max-w-3xl px-4 pt-16"><h1>The status cannot be shown right now</h1><p className="mt-4 text-faint">This does not mean that the sites are down. Try again in a few minutes.</p></main>;

  const now = new Date();
  const down = view.sites.filter((s) => s.state === 'down').length;
  const title = !view.sites.length ? 'Nothing is listed here yet' : view.stale ? 'These results are old' : down ? (down === 1 ? 'One site is down' : `${down} sites are down`) : 'Every site is working';
  return (
    <main className="mx-auto max-w-3xl px-4 py-12 sm:py-20">
      <h1 className={down && !view.stale ? 'text-bad' : ''}>{title}</h1>
      <p className="mt-3 text-faint">{view.updatedAt ? `Last checked ${ago(view.updatedAt)}.` : 'No checks have finished yet.'} Checked from one place, so trouble near you may not show here.</p>
      <ul className="mt-10 border-t border-edge">
        {view.sites.map((site) => {
          const cells = monthCells(site.days, now);
          const bad = badCells(cells);
          const { state, word } = PUBLIC_STATE[site.state];
          return (
            <li key={site.name} className="border-b border-rule py-5">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4">
                <h2>{site.name}</h2>
                <StateMark state={state} label={word} />
              </div>
              <Strip cells={cells} from="90 days ago" to="Today" summary={`Last 90 days: ${bad ? `failures on ${bad} days` : 'no days with failures'}, ${cells.filter((c) => c.kind === 'none').length} days without data`} />
            </li>
          );
        })}
      </ul>
      <p className="mt-8 text-sm text-faint">A taller bar means that checks failed on that day. A dot means there is no data. Blue means the site was asleep and had to wake up.</p>
    </main>
  );
}
