import Link from 'next/link';
import { Action } from '@/components/action';
import { Refresh } from '@/components/refresh';
import { ThemeButton } from '@/components/theme';

const PAGES = [['/', 'Now'], ['/errors', 'Errors'], ['/settings', 'Settings'], ['/status', 'Status page']] as const;

export default function WatchLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-8">
    <div className="ledger min-h-dvh pb-24">
      <a href="#main" className="sr-only focus:not-sr-only">Skip to the page</a>
      <header className="log">
        <div className="when hidden sm:block" />
        <nav aria-label="Main" className="entry flex flex-wrap items-center gap-x-6 py-4">
          <span className="mr-auto font-head text-lg font-semibold">Night Watch</span>
          {PAGES.map(([href, name]) => <Link key={href} href={href} className="flex min-h-11 items-center">{name}</Link>)}
        </nav>
      </header>
      <main id="main">{children}</main>
      <footer className="log mt-16">
        <div className="when" />
        <div className="entry flex flex-wrap items-center gap-x-6 text-faint">
          <span className="mr-auto">All times are IST.</span>
          <ThemeButton />
          <Action method="POST" path="/auth/logout" goTo="/sign-in" className="min-h-11 underline decoration-edge underline-offset-4">Sign out</Action>
        </div>
      </footer>
      <Refresh />
    </div>
    </div>
  );
}
