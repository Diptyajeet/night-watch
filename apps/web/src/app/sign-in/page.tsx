import type { Metadata } from 'next';
import { load } from '@/lib/api';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ refused?: string }> }) {
  const [{ refused }, options] = await Promise.all([searchParams, load('/auth/options')]);
  return (
    <main className="mx-auto max-w-xl px-6 pt-[20vh]">
      <h1>Night Watch</h1>
      <p className="mt-4 text-lg text-faint">Only the owner can sign in.</p>
      {refused && <p role="alert" className="mt-4 text-bad">That sign-in did not work. Use the owner’s GitHub account and try again.</p>}
      <div className="mt-8 flex flex-wrap gap-4">
        {/* Plain links: these leave the app, so Next must not load them ahead of time. */}
        {options.github && <a href="/api/auth/github" className="btn btn-main">Sign in with GitHub</a>}
        {options.devLogin && <a href="/api/auth/dev" className="btn">Sign in locally</a>}
        {!options.github && !options.devLogin && <p>GitHub sign-in is not set up yet. See docs/OWNER_STEPS.md.</p>}
      </div>
    </main>
  );
}
