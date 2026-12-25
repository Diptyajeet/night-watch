import { readConfig } from '@nw/runtime';
import { addSite, connect, listSites, LIVE_SITES } from '../index.ts';

const { db, close } = connect(process.env.DATABASE_URL ?? readConfig({}).databaseUrl, 1);
const known = new Set((await listSites(db)).map((s) => s.url));
for (const s of LIVE_SITES.filter((s) => !known.has(s.url))) {
  await addSite(db, s);
  console.log(`Added ${s.name}`);
}
await close();
