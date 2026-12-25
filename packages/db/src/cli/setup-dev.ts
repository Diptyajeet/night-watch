import { readConfig } from '@nw/runtime';
import { addSite, connect, listSites, runMigrations } from '../index.ts';

// Prepares the local database for `pnpm dev`: tables, then a few naughty sites if there are none yet.
const config = readConfig(process.env);
if (config.production) throw new Error('This is for local use only. Use live:migrate and live:seed instead.');
const { db, close } = connect(config.databaseUrl, 1);
await runMigrations(db).catch((error: unknown) => {
  console.error('\nCould not prepare the local database. Is it running? Start it with: docker compose up -d --wait\n');
  throw error;
});
if (!(await listSites(db)).length) {
  const naughty = 'http://localhost:4600';
  await addSite(db, { name: 'Shop', url: `${naughty}/site/shop`, requiredText: 'Welcome' });
  await addSite(db, { name: 'Blog', url: `${naughty}/site/blog` });
  await addSite(db, { name: 'Slow gallery', url: `${naughty}/slow?ms=900`, slowMs: 500 });
  await addSite(db, { name: 'Sleepy store', url: `${naughty}/site/sleepy`, intervalMinutes: 1440, timeoutMs: 120_000, sleeps: true });
  console.log('Added four local test sites.');
}
await close();
