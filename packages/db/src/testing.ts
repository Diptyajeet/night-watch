import { randomBytes } from 'node:crypto';
import mysql from 'mysql2/promise';
import { connect, runMigrations, type Connection } from './client.ts';

/** TEST_DATABASE=tidb runs every database test against TiDB instead of MySQL. */
export const TEST_SERVER =
  process.env.TEST_DATABASE === 'tidb' ? 'mysql://root@127.0.0.1:4010' : 'mysql://root:local-only@127.0.0.1:3310';

export interface TestDatabase extends Connection {
  url: string;
  drop(): Promise<void>;
}

/** An empty database of its own for each test file, so files can run side by side. */
export async function createTestDatabase(connections = 10): Promise<TestDatabase> {
  const name = `test_${randomBytes(6).toString('hex')}`;
  const admin = await mysql.createConnection(TEST_SERVER);
  await admin.query(`CREATE DATABASE ${name}`);
  const url = `${TEST_SERVER}/${name}`;
  const connection = connect(url, connections);
  await runMigrations(connection.db);
  return {
    ...connection,
    url,
    async drop() {
      await connection.close();
      await admin.query(`DROP DATABASE ${name}`);
      await admin.end();
    },
  };
}
