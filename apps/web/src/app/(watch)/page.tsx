import Link from 'next/link';
import { Body, IncidentList, Section } from '@/components/log';
import { StateMark } from '@/components/state';
import { badCells, dayCells, Strip } from '@/components/strip';
import { load } from '@/lib/api';
import { ago, clock, every, percent } from '@/lib/format';

// Trouble first, then the owner's own order.
const URGENCY = { down: 0, failing: 1, slow: 2, asleep: 3, up: 3, waiting: 3, paused: 4 };

export default async function NowPage() {
  const view = await load('/now');
  const now = new Date();
  const sites = [...view.sites].sort((a, b) => URGENCY[a.state] - URGENCY[b.state]);
  return (
    <>
      <div className="log pt-8 sm:pt-14">
        <p className="when">{clock(now)}</p>
        <div className="entry">
          <h1 className={view.headline.tone === 'bad' ? 'text-bad' : ''}>{view.headline.text}</h1>
          <p className="mt-3 text-faint">
            {view.lastRunAt ? `Last round of checks: ${ago(view.lastRunAt)}.` : 'No round of checks has finished yet.'}
            {view.deadMessages ? <span className="text-bad"> {view.deadMessages} {view.deadMessages === 1 ? 'message' : 'messages'} could not be handled and need a look.</span> : null}
          </p>
        </div>
      </div>

      <Section title="Sites" note="The last 24 hours. A taller bar means failed checks. A dot means nothing was checked.">
        {!sites.length && <Body><p>Add the first site to start the watch.</p><Link href="/settings/sites/new" className="btn btn-main mt-4">Add a site</Link></Body>}
        <ul>
          {sites.map((site) => {
            const cells = dayCells(site.checks, now);
            const bad = badCells(cells);
            return (
              <li key={site.id} className="log">
                <div className="when pt-4 sm:pt-5"><StateMark state={site.state} /></div>
                <div className="entry border-b border-rule py-3 sm:grid sm:grid-cols-[14rem_1fr] sm:gap-6 sm:py-4">
                  <div className="mb-2 min-w-0 sm:mb-0">
                    <Link href={`/sites/${site.id}`} className="text-lg font-medium">{site.name}</Link>
                    <p className="text-sm text-faint">{site.lastCheckedAt ? `Checked ${ago(site.lastCheckedAt)}` : `Checked ${every(site.intervalMinutes)}`}</p>
                  </div>
                  <Strip cells={cells} from="24 h ago" to={`${percent(site.uptimeDay)}${site.uptimeDay === null ? '' : ' up'}`}
                    summary={`Last 24 hours: ${percent(site.uptimeDay)} up${bad ? `, with failures in ${bad} half-hours` : ''}`} />
                </div>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title="Latest incidents"><IncidentList incidents={view.incidents} empty="Nothing has gone wrong yet." /></Section>
    </>
  );
}
