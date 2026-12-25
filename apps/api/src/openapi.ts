import { writeFileSync } from 'node:fs';
import { connect } from '@nw/db';
import { createQueue, readConfig } from '@nw/runtime';
import { createApp, describeApi } from './app.ts';

// Writes openapi.json. Nothing is contacted: the database and queue connect only when used.
const config = readConfig({});
const { db, close } = connect(config.databaseUrl);
const app = await createApp({ config, queue: createQueue(config), db, now: () => new Date() });
await app.init();
writeFileSync('openapi.json', `${JSON.stringify(describeApi(app), null, 2)}\n`);
await app.close();
await close();
