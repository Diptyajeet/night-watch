import { readConfig } from '@nw/runtime';
import { addDemoHistory, connect, listSites } from '../index.ts';

// Fills the local database with 90 days of made-up checks, to see the dashboard with history in it.
const config = readConfig(process.env);
if (config.production) throw new Error('Made-up history must never reach the live database.');
const { db, close } = connect(config.databaseUrl);
for (const s of await listSites(db)) console.log(s.name, await addDemoHistory(db, s, 90, new Date()));
await close();
