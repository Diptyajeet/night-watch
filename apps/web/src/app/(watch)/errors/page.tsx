import type { Metadata } from 'next';
import Link from 'next/link';
import { ErrorList } from '@/components/error-list';
import { load } from '@/lib/api';

export const metadata: Metadata = { title: 'Errors' };
const STATES = [['open', 'Open'], ['resolved', 'Resolved'], ['ignored', 'Ignored']] as const;
const SORTS = [['recent', 'Most recent'], ['frequent', 'Most frequent']] as const;
const EMPTY = { open: 'No open errors. New ones appear here once a site has the reporter line.', resolved: 'Nothing has been marked as resolved.', ignored: 'Nothing is being ignored.' };

export default async function ErrorsPage({ searchParams }: { searchParams: Promise<{ state?: string; sort?: string }> }) {
  const asked = await searchParams;
  const state = STATES.find(([key]) => key === asked.state)?.[0] ?? 'open';
  const sort = SORTS.find(([key]) => key === asked.sort)?.[0] ?? 'recent';
  const { groups, dropped } = await load('/errors', { query: `state=${state}&sort=${sort}` });
  const choice = (href: string, name: string, on: boolean) => (
    <Link key={href} href={href} aria-current={on ? 'page' : undefined} className={`flex min-h-11 items-center ${on ? 'font-bold decoration-ink decoration-2' : 'text-faint'}`}>{name}</Link>
  );
  return (
    <>
      <div className="log pt-8 sm:pt-14">
        <div className="when" />
        <div className="entry border-b border-edge pb-3">
          <h1>Errors</h1>
          {dropped.map((d) => <p key={d.siteName} className="mt-3 text-warn">{d.siteName} sent too many reports today. {d.today.toLocaleString('en-IN')} or more were counted here but not kept.</p>)}
          <div className="mt-4 flex flex-wrap justify-between gap-x-10">
            <nav aria-label="State" className="flex gap-5">{STATES.map(([key, name]) => choice(`/errors?state=${key}&sort=${sort}`, name, key === state))}</nav>
            <nav aria-label="Order" className="flex gap-5">{SORTS.map(([key, name]) => choice(`/errors?state=${state}&sort=${key}`, name, key === sort))}</nav>
          </div>
        </div>
      </div>
      <ErrorList groups={groups} empty={EMPTY[state]} />
      {groups.length === 100 && <p className="log text-faint"><span className="when" /><span className="entry pt-4">Showing the first 100.</span></p>}
    </>
  );
}
