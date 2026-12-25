import type { Metadata } from 'next';
import Link from 'next/link';
import { Action } from '@/components/action';
import { ErrorList } from '@/components/error-list';
import { Body, IncidentList, Section } from '@/components/log';
import { SpeedChart } from '@/components/speed-chart';
import { StateMark } from '@/components/state';
import { badCells, monthCells, Strip } from '@/components/strip';
import { load } from '@/lib/api';
import { ago, day, every, percent, when } from '@/lib/format';

export const metadata: Metadata = { title: 'Site' };
const RANGES = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']] as const;

export default async function SitePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ range?: string }> }) {
  const [{ id }, { range: asked }] = await Promise.all([params, searchParams]);
  const range = RANGES.find(([key]) => key === asked)?.[0] ?? 'day';
  const [view, speed, errors] = await Promise.all([load('/sites/{id}', { id }), load('/sites/{id}/speed', { id, query: `range=${range}` }), load('/errors', { query: `siteId=${id}` })]);
  const { site, uptime } = view;
  const cells = monthCells(view.days, new Date());
  const bad = badCells(cells);
  return (
    <>
      <div className="log pt-8 sm:pt-14">
        <div className="when pt-2"><StateMark state={view.state} /></div>
        <div className="entry">
          <h1>{site.name}</h1>
          <p className="mt-3 break-words text-faint"><a href={site.url} rel="noreferrer" target="_blank">{site.url}</a></p>
          <p className="text-faint">
            Checked {every(site.intervalMinutes)}{site.lastCheckedAt ? `, last ${ago(site.lastCheckedAt)}` : ''}.
            {view.state === 'paused' && site.pausedUntil ? ` Paused until ${when(site.pausedUntil)}.` : ''}
            {site.certificateEndsAt ? ` Its certificate is good until ${day(site.certificateEndsAt)}.` : ''}
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            {view.state === 'paused'
              ? <Action method="POST" path={`/sites/${id}/pause`} body={{ hours: 0 }}>Resume checks</Action>
              : <Action method="POST" path={`/sites/${id}/pause`} body={{ hours: 2 }}>Pause for 2 hours</Action>}
            <Link href={`/settings/sites/${id}`} className="btn">Change settings</Link>
          </div>
        </div>
      </div>

      <Section title="Uptime">
        <Body>
          <p className="text-lg">
            <strong>{percent(uptime.days7)}</strong> over 7 days, <strong>{percent(uptime.days30)}</strong> over 30, and <strong>{percent(uptime.days90)}</strong> over 90.
          </p>
          <div className="mt-4"><Strip cells={cells} from="90 days ago" to="Today" summary={`The last 90 days: ${bad ? `${bad} days with failures` : 'no days with failures'}, ${cells.filter((c) => c.kind === 'none').length} days without data`} /></div>
        </Body>
      </Section>

      <Section title="Speed">
        <Body>
          <nav aria-label="Period" className="mb-4 flex gap-5">
            {RANGES.map(([key, name]) => (
              <Link key={key} href={`?range=${key}`} scroll={false} aria-current={key === range ? 'page' : undefined} className={`flex min-h-11 items-center ${key === range ? 'font-bold decoration-ink decoration-2' : 'text-faint'}`}>{name}</Link>
            ))}
          </nav>
          <SpeedChart points={speed} limitMs={site.slowMs} />
        </Body>
      </Section>

      <Section title="Incidents"><IncidentList incidents={view.incidents} empty="This site has never been down on our watch." /></Section>

      <Section title="Open errors"><ErrorList groups={errors.groups} empty="No open errors from this site." /></Section>
    </>
  );
}
