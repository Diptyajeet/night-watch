import { readConfig } from '@nw/runtime';
import mysql from 'mysql2/promise';
import { connect, runMigrations, tlsFor } from '../index.ts';

// DATABASE_URL is the only setting this needs. The database itself is created if it is missing.
const url = process.env.DATABASE_URL || readConfig({}).databaseUrl;
const { host, pathname } = new URL(url);
const name = pathname.slice(1);
if (!/^\w+$/.test(name)) throw new Error('DATABASE_URL must end with the name of the database, such as /night_watch');

const server = new URL(url);
server.pathname = '/';
const admin = await mysql.createConnection({ uri: server.href, ...tlsFor(url) });
await admin.query(`CREATE DATABASE IF NOT EXISTS ${name}`);
await admin.end();

const { db, close } = connect(url, 1);
await runMigrations(db);
await close();
console.log(`Migrations are done on ${host}.`);
