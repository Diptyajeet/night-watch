import { readConfig } from '@nw/runtime';
import { connect, runMigrations } from '../index.ts';

// DATABASE_URL is the only setting this needs.
const url = process.env.DATABASE_URL ?? readConfig({}).databaseUrl;
const { db, close } = connect(url, 1);
await runMigrations(db);
await close();
console.log(`Migrations are done on ${new URL(url).host}.`);
