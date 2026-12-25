import type { Metadata } from 'next';
import Link from 'next/link';
import { Action } from '@/components/action';
import { Body, Entry, Section } from '@/components/log';
import { QuietForm } from '@/components/quiet-form';
import { load } from '@/lib/api';
import { every, when } from '@/lib/format';

export const metadata: Metadata = { title: 'Settings' };
const STATUS = { sent: 'Sent', pending: 'Waiting', sending: 'Being sent', held: 'Held back', summarised: 'In a summary', failed: 'Not sent' };

export default async function SettingsPage() {
  const [sites, settings, alerts] = await Promise.all([load('/sites'), load('/settings'), load('/alerts')]);
  return (
    <>
      <div className="log pt-8 sm:pt-14"><div className="when" /><div className="entry"><h1>Settings</h1></div></div>
      <Section title="Sites">
        <ul>
          {sites.map((s) => (
            <li key={s.id} className="log">
              <div className="when" />
              <div className="entry flex flex-wrap items-baseline gap-x-4 border-b border-rule py-3">
                <Link href={`/settings/sites/${s.id}`} className="font-medium">{s.name}</Link>
                <span className="min-w-0 break-words text-faint">{s.url}</span>
                <span className="ml-auto text-faint">{every(s.intervalMinutes)}</span>
              </div>
            </li>
          ))}
        </ul>
        <Body><Link href="/settings/sites/new" className="btn btn-main">Add a site</Link></Body>
      </Section>
      <Section title="Quiet hours"><Body><QuietForm settings={settings} /></Body></Section>
      <Section title="Messages" note="Telegram first. Discord takes over when Telegram keeps failing. Their keys live with the worker, not here.">
        <Body><Action method="POST" path="/alerts/test" done="On its way. It appears below when it is sent.">Send a test alert</Action></Body>
        <ul className="mt-2">
          {alerts.map((a) => (
            <Entry key={a.id} at={when(a.sentAt ?? a.createdAt)}>
              <span className={a.status === 'failed' ? 'text-bad' : ''}>{STATUS[a.status]}{a.channel ? ` by ${a.channel === 'discord' ? 'Discord' : 'Telegram'}` : ''}</span>
              <span className="text-faint"> {a.text.split('\n', 1)[0] || 'Summary'}{a.lastError && a.status !== 'sent' ? `. ${a.lastError}` : ''}</span>
            </Entry>
          ))}
        </ul>
      </Section>
    </>
  );
}
