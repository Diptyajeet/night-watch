import Link from 'next/link';
import type { ErrorGroup } from '@/lib/types';
import { when } from '@/lib/format';
import { Body, Entry } from './log';

export const seen = (count: number) => (count === 1 ? 'once' : `${count.toLocaleString('en-IN')} times`);

export function ErrorList({ groups, empty }: { groups: ErrorGroup[]; empty: string }) {
  if (!groups.length) return <Body><p className="text-faint">{empty}</p></Body>;
  return (
    <ul>
      {groups.map((g) => (
        <Entry key={g.id} at={when(g.lastSeen)}>
          <Link href={`/errors/${g.id}`} className="font-medium break-words">{g.type}: {g.message}</Link>
          <p className="text-faint">{g.siteName}, seen {seen(g.count)}{g.cameBack ? <span className="font-medium text-warn">. Came back</span> : ''}</p>
        </Entry>
      ))}
    </ul>
  );
}
