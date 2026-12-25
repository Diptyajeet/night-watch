import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';
import mysql from 'mysql2/promise';

// Starts the whole product for the browser tests, with its own ports, database and queue, and with
// time running fast: one "minute" lasts 600 ms, so a check every five minutes happens every 3 seconds.
const root = path.join(import.meta.dirname, '..');
const server = 'mysql://root:local-only@127.0.0.1:3310';
const env = {
  ...process.env,
  DATABASE_URL: `${server}/night_watch_e2e`,
  QUEUE_URL: 'http://127.0.0.1:9324/000000000000/night-watch-e2e',
  WEB_URL: 'http://localhost:3101',
  API_URL: 'http://localhost:4101',
  TELEGRAM_API_URL: 'http://127.0.0.1:4601/telegram',
  ALLOW_PRIVATE_HOSTS: 'localhost:4601',
  MINUTE_MS: '600',
  NEXT_DIST: '.next-e2e',
};

const admin = await mysql.createConnection(server);
await admin.query('DROP DATABASE IF EXISTS night_watch_e2e');
await admin.query('CREATE DATABASE night_watch_e2e');
await admin.end();

const children: ChildProcess[] = [];
const require = createRequire(import.meta.url);
const start = (app: string, args: string[], more = {}) => {
  const child = spawn(process.execPath, args, { cwd: path.join(root, app), env: { ...env, ...more }, stdio: 'inherit' });
  children.push(child);
  return child;
};
const finish = (child: ChildProcess) => new Promise<void>((resolve, reject) => child.on('exit', (code) => (code ? reject(new Error(`Stopped with ${code}`)) : resolve())));
const ts = ['--import', 'tsx'];
const next = require.resolve('next/dist/bin/next', { paths: [path.join(root, 'apps/web')] });

process.on('exit', () => children.forEach((c) => c.kill()));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit());

await finish(start('packages/reporter', [...ts, 'build.ts'])); // The dashboard serves this file, so it comes before the build.
await Promise.all([
  finish(start('packages/db', [...ts, 'src/cli/migrate.ts'])),
  process.env.SKIP_WEB_BUILD ? undefined : finish(start('apps/web', [next, 'build'], { NODE_ENV: 'production' })),
]);
start('apps/naughty', [...ts, 'src/main.ts'], { PORT: '4601' });
start('apps/api', [...ts, 'src/main.ts'], { PORT: '4101' });
start('apps/checker', [...ts, 'src/local.ts']);
start('apps/worker', [...ts, 'src/local.ts']);
start('apps/web', [next, 'start', '-p', '3101'], { NODE_ENV: 'production' });
