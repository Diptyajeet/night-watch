import type { Metadata } from 'next';
import { SiteForm } from '@/components/site-form';

export const metadata: Metadata = { title: 'Add a site' };

export default function NewSitePage() {
  return (
    <div className="log pt-8 sm:pt-14">
      <div className="when" />
      <div className="entry"><h1 className="mb-8">Add a site</h1><SiteForm /></div>
    </div>
  );
}
