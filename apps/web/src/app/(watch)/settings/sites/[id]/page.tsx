import type { Metadata } from 'next';
import Link from 'next/link';
import { Action } from '@/components/action';
import { Body, Section } from '@/components/log';
import { SiteForm } from '@/components/site-form';
import { load } from '@/lib/api';

export const metadata: Metadata = { title: 'Change a site' };

export default async function ChangeSitePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { site } = await load('/sites/{id}', { id });
  return (
    <>
      <div className="log pt-8 sm:pt-14">
        <div className="when" />
        <div className="entry">
          <h1>{site.name}</h1>
          <p className="mt-3 mb-8"><Link href={`/sites/${id}`}>See its history</Link></p>
          <SiteForm site={site} />
        </div>
      </div>
      <Section title="Remove this site">
        <Body>
          <p className="mb-4 text-faint">This also deletes its history, incidents and errors. To stop checks for a while, pause it instead.</p>
          <Action method="DELETE" path={`/sites/${id}`} goTo="/settings" className="btn btn-danger" confirm={`Remove ${site.name} and all its history? This cannot be undone.`}>Remove {site.name}</Action>
        </Body>
      </Section>
    </>
  );
}
