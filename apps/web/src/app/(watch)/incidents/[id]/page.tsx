import type { Metadata } from 'next';
import Link from 'next/link';
import { Entry, Section } from '@/components/log';
import { StateMark } from '@/components/state';
import { load } from '@/lib/api';
import { formatDuration, ms, when } from '@/lib/format';
import type { Answer } from '@/lib/types';

export const metadata: Metadata = { title: 'Incident' };
type Check = Answer<'/incidents/{id}'>['checks'][number];
type Alert = Answer<'/incidents/{id}'>['alerts'][number];

/** Joins checks in a row that saw the same thing, so a long outage stays readable. */
function runsOf(checks: Check[]): Check[][] {
  const runs: Check[][] = [];
  const key = (c: Check) => `${c.outcome}|${c.failureType}|${c.detail}`;
  for (const check of checks) {
    const last = runs.at(-1);
    // The first failure always stands alone: it is what the owner looks for.
    if (last && key(last[0]!) === key(check) && !(check.outcome === 'down' && last.length === 1 && last === runs.find((r) => r[0]!.outcome === 'down'))) last.push(check);
    else runs.push([check]);
  }
  return runs;
}

function sayRun(run: Check[]): string {
  const first = run[0]!;
  const count = run.length > 1 ? `${run.length} checks, until ${when(run.at(-1)!.at)}. ` : '';
  if (first.outcome !== 'down') return `${count}Answered ${first.statusCode ?? ''} in ${ms(first.totalMs)}`;
  return `${count}${first.detail ?? 'Failed'}${first.failureType ? ` (${first.failureType})` : ''}, after ${ms(first.totalMs)}. Tried ${first.tries === 1 ? 'once' : `${first.tries} times`}`;
}

const sayAlert = (a: Alert) =>
  ({
    sent: `Message sent by ${a.channel === 'discord' ? 'Discord' : 'Telegram'}`,
    pending: a.lastError ? `Message not sent yet: ${a.lastError}` : 'Message waiting to be sent',
    sending: 'Message being sent',
    held: 'Message held back for the next summary',
    summarised: 'Message sent as part of a summary',
    failed: `Message never sent: ${a.lastError ?? 'unknown reason'}`,
  })[a.status];

export default async function IncidentPage({ params }: { params: Promise<{ id: string }> }) {
  const { incident, checks, alerts } = await load('/incidents/{id}', { id: (await params).id });
  const lasted = formatDuration((incident.endedAt ? Date.parse(incident.endedAt) : new Date().getTime()) - Date.parse(incident.startedAt));
  const name = incident.siteName ?? 'Night Watch itself';

  const events = [
    ...runsOf(checks).map((run) => ({
      at: run[0]!.at, order: 0,
      what: <><StateMark state={run[0]!.outcome} label={run[0]!.outcome === 'down' ? 'Failed' : run[0]!.outcome === 'unknown' ? 'Not counted' : 'Worked'} /> <span className="text-faint">{sayRun(run)}.</span></>,
    })),
    { at: incident.openedAt, order: 1, what: <strong>Incident opened</strong> },
    ...(incident.closedAt ? [{ at: incident.closedAt, order: 1, what: <strong>Incident closed</strong> }] : []),
    ...alerts.map((a) => ({ at: a.sentAt ?? a.createdAt, order: 2, what: <span className={a.status === 'failed' ? 'text-bad' : ''}>{sayAlert(a)}.</span> })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.order - b.order);

  return (
    <>
      <div className="log pt-8 sm:pt-14">
        <p className="when">{when(incident.startedAt)}</p>
        <div className="entry">
          <h1>{incident.siteId ? `${name} ${incident.endedAt ? 'was' : 'has been'} down for ${lasted}` : `Night Watch had a problem of its own for ${lasted}`}</h1>
          <p className="mt-3 text-lg text-faint">{incident.saw}.</p>
          {incident.siteId && <p className="mt-3"><Link href={`/sites/${incident.siteId}`}>All about {name}</Link></p>}
        </div>
      </div>
      <Section title="What happened">
        <ol>{events.map((e, i) => <Entry key={i} at={when(e.at)}>{e.what}</Entry>)}</ol>
      </Section>
    </>
  );
}
