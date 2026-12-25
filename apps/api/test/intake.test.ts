import { addSite, listSites, schema } from '@nw/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApi, type Api } from './helpers.ts';

let api: Api;
let key: string;
const ORIGIN = 'https://shop.example';
beforeAll(async () => {
  api = await startApi({ reportsPerMinute: 50, reportsPerDay: 1000 });
  await addSite(api.db, { name: 'Shop', url: `${ORIGIN}/home` });
  key = (await listSites(api.db))[0]!.publicKey;
});
afterAll(() => api.stop());
beforeEach(async () => void (await api.db.delete(schema.intakeUsage)));

const report = (more = {}) => ({ type: 'TypeError', message: 'x', stack: 'at a (https://shop.example/a.js:1:1)', url: ORIGIN, at: new Date().toISOString(), ...more });
const post = (body: string, { origin = ORIGIN, to = key }: { origin?: string | null; to?: string } = {}) =>
  api.raw(`/intake/${to}`, { method: 'POST', body, headers: { 'content-type': 'text/plain', ...(origin ? { origin } : {}) } });
const good = (n = 1) => JSON.stringify({ reports: Array.from({ length: n }, () => report()) });

describe('the intake', () => {
  it('takes a good report, scrubs it, and queues it', async () => {
    const response = await post(JSON.stringify({ reports: [report({ message: 'password: hunter2' })] }));
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(api.queued.at(-1)).toMatchObject({ kind: 'errors', reports: [{ message: 'password: [hidden]' }] });
  });

  it('refuses everything else and stays up', async () => {
    const before = api.queued.length;
    const big = JSON.stringify({ reports: [report({ stack: 'x'.repeat(40_000) })] });
    const cases: [Promise<Response>, number][] = [
      [post(big), 413],
      [post('not json'), 400],
      [post('{}'), 400],
      [post('[]'), 400],
      [post(JSON.stringify({ reports: [] })), 400],
      [post(good(21)), 400],
      [post(JSON.stringify({ reports: [{ type: 1 }] })), 400],
      [post(JSON.stringify({ reports: [report({ message: { a: 1 } })] })), 400],
      [post(good(), { origin: 'https://evil.example' }), 403],
      [post(good(), { origin: null }), 403],
      [post(good(), { to: `nw_${'0'.repeat(32)}` }), 403],
      [post(good(), { to: "nw_' OR 1=1" }), 400],
    ];
    for (const [i, [response, status]] of cases.entries()) expect((await response).status, `case ${i}`).toBe(status);
    expect(api.queued).toHaveLength(before);
    expect((await post(good())).status).toBe(200);
  });

  it('stops a flood exactly at the limit, counts what it drops, and barely touches the database', async () => {
    const before = api.queued.length;
    const statuses: number[] = [];
    for (let round = 0; round < 10; round++) statuses.push(...(await Promise.all(Array.from({ length: 200 }, () => post(good()).then((r) => r.status)))));
    const taken = statuses.filter((s) => s === 200).length;
    expect(taken).toBeLessThanOrEqual(100); // 50 a minute, and the test may cross into a second minute.
    expect(taken).toBeGreaterThan(0);
    expect(api.queued.length - before).toBe(taken);
    expect(statuses.every((s) => s === 200 || s === 429)).toBe(true);
    const usage = await api.db.select().from(schema.intakeUsage);
    expect(usage.reduce((sum, u) => sum + u.dropped, 0)).toBeGreaterThan(0);
    expect(usage.length).toBeLessThanOrEqual(3);
    await api.signIn();
    expect((await api.call('GET', '/errors')).body.dropped).toEqual([{ siteName: 'Shop', today: expect.any(Number) as number }]);
  });
});
