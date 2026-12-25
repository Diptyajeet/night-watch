import { addSite, recordCheck, schema } from '@nw/db';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { startApi, type Api } from './helpers.ts';

let api: Api;
let clock = new Date('2026-12-25T10:00:00Z');
beforeAll(async () => {
  api = await startApi({}, { now: () => clock });
  const bad = { outcome: 'down' as const, statusCode: 500, totalMs: 1, firstByteMs: 1, failureType: 'status' as const, detail: 'secret detail', tries: 1, certificateEndsAt: null };
  const id = await addSite(api.db, { name: 'Shop', url: 'https://internal-name.example/path', intervalMinutes: 1440 });
  await addSite(api.db, { name: 'Hidden', url: 'https://hidden.example', onStatusPage: false });
  await recordCheck(api.db, id, clock, clock, bad, 'http://dash');
});
afterAll(() => api.stop());

it('shows names, states and days to anyone, and nothing internal', async () => {
  const response = await api.raw('/status');
  expect(response.status).toBe(200);
  const text = await response.text();
  expect(JSON.parse(text).sites).toEqual([{ name: 'Shop', state: 'down', days: [{ day: '2026-12-25', checks: 1, down: 1, asleep: 0 }] }]);
  for (const hidden of ['internal-name', 'Hidden', 'secret detail', 'nw_', '500']) expect(text).not.toContain(hidden);
});

it('answers the heartbeat with 503 when the checks have stopped', async () => {
  expect((await api.raw('/heartbeat')).status).toBe(503);
  await api.db.update(schema.setting).set({ lastRunAt: clock });
  const good = await api.raw('/heartbeat');
  expect([good.status, await good.json()]).toEqual([200, { ok: true, lastRunSecondsAgo: 0 }]);
  clock = new Date(clock.getTime() + 17 * 60_000);
  expect((await api.raw('/heartbeat')).status).toBe(503);
});
