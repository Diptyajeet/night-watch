import '@fontsource-variable/atkinson-hyperlegible-mono/index.css';
import '@fontsource-variable/atkinson-hyperlegible-next/index.css';
import '@fontsource-variable/bitter/index.css';
import './globals.css';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';

export const metadata: Metadata = { title: { default: 'Night Watch', template: '%s | Night Watch' }, description: 'Watches my sites and tells me when one breaks.' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get('nw_theme')?.value === 'light' ? 'light' : 'dark';
  return (
    <html lang="en" data-theme={theme}>
      <body>{children}</body>
    </html>
  );
}
