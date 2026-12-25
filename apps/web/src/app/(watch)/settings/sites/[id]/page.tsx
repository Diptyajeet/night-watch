import type { Metadata } from 'next';
import Link from 'next/link';
import { Action } from '@/components/action';
import { Body, Section } from '@/components/log';
import { Snippet } from '@/components/snippet';
import { SiteForm } from '@/components/site-form';
import { load } from '@/lib/api';

export const metadata: Metadata = { title: 'Change a site' };

export default async function ChangeSitePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ site }, settings] = await Promise.all([load('/sites/{id}', { id }), load('/settings')]);
  const snippet = `<script src="${settings.webUrl}/reporter.js" data-to="${settings.apiUrl}/intake/${site.publicKey}" async></script>`;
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
      <Section title="Collect errors" note="Paste this line into the site’s page, inside <head>. It works only for this site.">
        <Body>
          <Snippet text={snippet} />
          <p className="mt-6 mb-3 text-faint">The key inside it is public. If someone misuses it, replace it, then paste the new line into the site.</p>
          <Action method="POST" path={`/sites/${id}/key`} done="Replaced. The old key stops working within a minute." confirm="Replace the key? The line now on the site will stop working.">Replace the key</Action>
        </Body>
      </Section>
      <Section title="Remove this site">
        <Body>
          <p className="mb-4 text-faint">This also deletes its history, incidents and errors. To stop checks for a while, pause it instead.</p>
          <Action method="DELETE" path={`/sites/${id}`} goTo="/settings" className="btn btn-danger" confirm={`Remove ${site.name} and all its history? This cannot be undone.`}>Remove {site.name}</Action>
        </Body>
      </Section>
    </>
  );
}
