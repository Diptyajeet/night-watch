import Link from 'next/link';
import type { IncidentBrief } from '@/lib/types';
import { formatDuration, when } from '@/lib/format';
import { StateMark } from './state';

/** One line of the logbook: a time in the margin and what happened beside it. */
export function Entry({ at, children }: { at?: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="log">
      <div className="when pt-3">{at}</div>
      <div className="entry border-b border-rule pb-3 sm:pt-3">{children}</div>
    </li>
  );
}

export function Section({ title, children, note }: { title: string; children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <section className="mt-12">
      <div className="log">
        <div className="when" />
        <div className="entry border-b border-edge pb-2">
          <h2>{title}</h2>
          {note && <p className="text-faint">{note}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

/** Lines the content up with the entries when it is not a list. */
export const Body = ({ children }: { children: React.ReactNode }) => (
  <div className="log">
    <div className="when" />
    <div className="entry pt-4">{children}</div>
  </div>
);

export function IncidentList({ incidents, empty }: { incidents: IncidentBrief[]; empty: string }) {
  if (!incidents.length) return <Body><p className="text-faint">{empty}</p></Body>;
  return (
    <ul>
      {incidents.map((i) => (
        <Entry key={i.id} at={when(i.startedAt)}>
          <Link href={`/incidents/${i.id}`} className="font-medium">
            {i.siteName ?? 'Night Watch itself'}
          </Link>
          <span className="text-faint">
            {' '}{i.saw}.{' '}
            {i.endedAt ? `Lasted ${formatDuration(Date.parse(i.endedAt) - Date.parse(i.startedAt))}.` : ''}
          </span>
          {!i.endedAt && <span className="ml-2"><StateMark state="down" label="Still open" /></span>}
        </Entry>
      ))}
    </ul>
  );
}
