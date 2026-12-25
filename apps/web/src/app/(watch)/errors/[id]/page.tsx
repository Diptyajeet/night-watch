import type { Metadata } from 'next';
import Link from 'next/link';
import { Action } from '@/components/action';
import { seen } from '@/components/error-list';
import { Body, Section } from '@/components/log';
import { load } from '@/lib/api';
import { when } from '@/lib/format';

export const metadata: Metadata = { title: 'Error' };
const SAY = { open: 'Open', resolved: 'Resolved', ignored: 'Ignored' };

// React prints everything here as plain text, so markup inside a report is shown, never run.
export default async function ErrorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { group, examples } = await load('/errors/{id}', { id });
  const move = (state: 'open' | 'resolved' | 'ignored', name: string) => <Action key={state} method="PATCH" path={`/errors/${id}`} body={{ state }}>{name}</Action>;
  return (
    <>
      <div className="log pt-8 sm:pt-14">
        <p className="when">{SAY[group.state]}</p>
        <div className="entry">
          <p className="text-faint">{group.type}{group.cameBack && <strong className="text-warn">. Came back after you resolved it</strong>}</p>
          <h1 className="mt-1 text-2xl! break-words sm:text-3xl!">{group.message || 'No message'}</h1>
          <p className="mt-4 text-faint">
            Seen {seen(group.count)} on <Link href={`/sites/${group.siteId}`}>{group.siteName}</Link>, first {when(group.firstSeen)}, last {when(group.lastSeen)}.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            {group.state !== 'resolved' && move('resolved', 'Mark as resolved')}
            {group.state !== 'ignored' && move('ignored', 'Ignore')}
            {group.state !== 'open' && move('open', 'Open again')}
          </div>
        </div>
      </div>
      <Section title="Examples" note="Up to 20 are kept, for 14 days. Private values are hidden before they are saved.">
        {!examples.length && <Body><p className="text-faint">The examples have been deleted. The count above is still right.</p></Body>}
        <ol>
          {examples.map((e, i) => (
            <li key={e.id} className="log">
              <div className="when pt-4">{when(e.happenedAt)}</div>
              <details className="entry border-b border-rule py-3" open={i === 0}>
                <summary className="min-h-8 break-words">{e.url}</summary>
                <pre tabIndex={0} className="mt-2 max-h-96 overflow-auto bg-raised p-4 font-mono text-sm whitespace-pre">{e.stack || e.message}</pre>
              </details>
            </li>
          ))}
        </ol>
      </Section>
    </>
  );
}
