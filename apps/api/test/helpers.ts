import type { AddressInfo } from 'node:net';
import type { QueueMessage } from '@nw/core';
import { createTestDatabase } from '@nw/db/testing';
import { readConfig, type Config } from '@nw/runtime';
import { createApp } from '../src/app.ts';
import type { Deps } from '../src/core.ts';

/** The real app on a real port with a real database. Only the queue is a list. */
export async function startApi(changes: Partial<Config> = {}, more: Partial<Deps> = {}) {
  const database = await createTestDatabase();
  const queued: QueueMessage[] = [];
  const config = { ...readConfig({}), ...changes };
  const app = await createApp({
    db: database.db, config, now: () => new Date(),
    queue: { send: async (m) => void queued.push(m), deadCount: async () => 0 },
    ...more,
  });
  await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  let cookie = '';
  const raw = (path: string, init: RequestInit = {}) => fetch(base + path, { redirect: 'manual', ...init });
  return {
    db: database.db, queued, base, raw,
    /** Signs in and remembers the cookie. */
    async signIn() {
      cookie = (await raw('/auth/dev')).headers.get('set-cookie')!.split(';')[0]!;
      return cookie;
    },
    /** A request as the dashboard would make it. */
    async call(method: string, path: string, body?: unknown) {
      const response = await raw(path, {
        method, headers: { cookie, origin: config.webUrl, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { status: response.status, body: (await response.json()) as any };
    },
    async stop() {
      await app.close();
      await database.drop();
    },
  };
}
export type Api = Awaited<ReturnType<typeof startApi>>;
