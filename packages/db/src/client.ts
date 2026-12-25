import { fileURLToPath } from 'node:url';
import { drizzle, type MySql2Database } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import mysql from 'mysql2/promise';
import * as schema from './schema.ts';

export type Db = MySql2Database<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export interface Connection {
  db: Db;
  pool: mysql.Pool;
  close(): Promise<void>;
}

/** TiDB Cloud needs TLS, and local MySQL has no certificate, so every host but this machine uses it. */
export const tlsFor = (url: string) =>
  /^(localhost|127\.0\.0\.1)$/.test(new URL(url).hostname) ? {} : { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } };

export function connect(url: string, connections = 5): Connection {
  const pool = mysql.createPool({
    uri: url,
    timezone: 'Z',
    connectionLimit: connections,
    ...tlsFor(url),
  });
  return { pool, db: drizzle({ client: pool, schema, mode: 'default', casing: 'snake_case' }), close: () => pool.end() };
}

export async function runMigrations(db: Db): Promise<void> {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)) });
}

/** The database's own error number, which Drizzle wraps in its own error. */
export function errorNumber(error: unknown): number | undefined {
  for (let e = error; e instanceof Error; e = e.cause) if ('errno' in e && typeof e.errno === 'number') return e.errno;
  return undefined;
}

export const isDuplicate = (error: unknown) => errorNumber(error) === 1062;

// Deadlock and lock timeout in MySQL, then write conflicts in TiDB. All mean "nothing was saved, try again".
const TRY_AGAIN = new Set([1213, 1205, 9007, 8002, 8022, 8028]);

/** For when a row is not there yet, but will be in a moment. */
export class NotYet extends Error {}

const mayTryAgain = (error: unknown): boolean =>
  error instanceof NotYet ||
  TRY_AGAIN.has(errorNumber(error) ?? 0) ||
  // TiDB has no number of its own for this one.
  (error instanceof Error && error.cause instanceof Error && error.cause.message.includes('lock retry limit reached'));

/**
 * Runs `work` in one transaction, again if the database asks for it. "Read committed" lets a
 * transaction see what others saved while it waited for a lock, which the counting relies on.
 */
export const inTransaction = <T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> =>
  tryAgain(() => db.transaction(work, { isolationLevel: 'read committed' }));

export async function tryAgain<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt >= 8 || !mayTryAgain(error)) throw error;
      await new Promise((r) => setTimeout(r, Math.random() * 30 * 2 ** attempt));
    }
  }
}
