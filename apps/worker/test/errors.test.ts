import type { ErrorReport } from '@nw/core';
import { addSite, runDailyJob, schema } from '@nw/db';
import { createTestDatabase, type TestDatabase } from '@nw/db/testing';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { handleMessage } from '../src/handle.ts';

let t: TestDatabase;
let siteId: number;
beforeAll(async () => {
  t = await createTestDatabase(20);
  siteId = await addSite(t.db, { name: 'Shop', url: 'https://shop.example' });
});
afterAll(() => t.drop());
beforeEach(async () => {
  for (const table of [schema.errorGroup, schema.errorEvent, schema.handledMessage, schema.alert]) await t.db.delete(table);
});

const deps = () => ({
  db: t.db,
  queue: { send: async () => undefined, deadCount: async () => 0 },
  config: { webUrl: 'http://dash', telegramToken: '', telegramChatId: '', telegramApiUrl: '', discordWebhookUrl: '' },
});
const report = (fn: string, more: Partial<ErrorReport> = {}): ErrorReport => ({
  type: 'TypeError', message: 'x is undefined', stack: `TypeError: x\n    at ${fn} (https://shop.example/app.js:1:1)`, url: 'https://shop.example/', at: new Date().toISOString(), ...more,
});
const deliver = (id: string, reports: ErrorReport[]) => handleMessage(deps(), JSON.stringify({ id, kind: 'errors', siteId, reports }));
const groups = () => t.db.select().from(schema.errorGroup);
const alerts = async () => (await t.db.select().from(schema.alert)).map((a) => a.kind);

it('counts the same message once when it arrives 50 times together', async () => {
  await Promise.all(Array.from({ length: 50 }, () => deliver('same', [report('a'), report('a'), report('b')])));
  expect((await groups()).map((g) => g.count).sort()).toEqual([1, 2]);
  expect(await alerts()).toEqual(['new_error', 'new_error']);
});

it('counts 5,000 reports in 1,000 mixed-up messages exactly, though a fifth arrive twice', async () => {
  const messages = Array.from({ length: 1000 }, (_, i) => ({ id: `m${i}`, reports: Array.from({ length: 5 }, (_, j) => report(`f${(i + j) % 7}`)) }));
  const expected = new Map<string, number>();
  for (const m of messages) for (const r of m.reports) expected.set(r.stack, (expected.get(r.stack) ?? 0) + 1);
  const mixed = (id: string) => [...id].reverse().join('');
  const all = [...messages, ...messages.slice(0, 200)].sort((a, b) => (mixed(a.id) < mixed(b.id) ? -1 : 1));
  const start = performance.now();
  let next = 0;
  await Promise.all(Array.from({ length: 20 }, async () => { for (let m; (m = all[next++]); ) await deliver(m.id, m.reports); }));
  const seconds = (performance.now() - start) / 1000;
  console.log(`MEASURED worker: ${Math.round(5000 / seconds)} errors a second`);
  const found = await groups();
  expect(found).toHaveLength(7);
  expect(found.reduce((sum, g) => sum + g.count, 0)).toBe(5000);
  expect(found.map((g) => g.count).sort()).toEqual([...expected.values()].sort());
  // Up to 20 examples each, and one message for each new group.
  expect(await t.db.select().from(schema.errorEvent)).toHaveLength(140);
  expect(await alerts()).toHaveLength(7);
}, 180_000);

describe('states', () => {
  it('opens a resolved error again, marks it, and says so once', async () => {
    await deliver('1', [report('a')]);
    await t.db.update(schema.errorGroup).set({ state: 'resolved' });
    await deliver('2', [report('a')]);
    await deliver('3', [report('a')]);
    expect(await groups()).toMatchObject([{ state: 'open', cameBack: true, count: 3 }]);
    expect(await alerts()).toEqual(['new_error', 'error_back']);
  });
  it('keeps an ignored error quiet but counted', async () => {
    await deliver('1', [report('a')]);
    await t.db.update(schema.errorGroup).set({ state: 'ignored' });
    await deliver('2', [report('a')]);
    expect(await groups()).toMatchObject([{ state: 'ignored', count: 2 }]);
    expect(await alerts()).toEqual(['new_error']);
  });
});

it('never saves planted secrets, even when a report skips the browser script', async () => {
  const secrets = ['asha.rao@example.com', 'hunter2', 'sk_live_notARealKey123456', '4111 1111 1111 1111', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc', 'tok_in_query'];
  const text = `user ${secrets[0]} password=${secrets[1]} key ${secrets[2]} card ${secrets[3]} jwt ${secrets[4]} at https://shop.example/pay?t=${secrets[5]}`;
  await deliver('p', [report('a', { type: `Err ${secrets[0]}`, message: text, stack: `Error: ${text}\n    at pay (https://shop.example/a.js?v=${secrets[5]}:1:1)`, url: `https://shop.example/${secrets[0]}?t=${secrets[5]}#${secrets[1]}` })]);
  const everything = JSON.stringify([await groups(), await t.db.select().from(schema.errorEvent), await t.db.select().from(schema.alert)]);
  expect(everything).toContain('[email]');
  for (const secret of secrets) expect(everything).not.toContain(secret);
});

it('deletes examples after 14 days and keeps the count', async () => {
  await deliver('1', [report('a'), report('a')]);
  await runDailyJob(t.db, new Date(Date.now() + 13 * 86_400_000));
  expect(await t.db.select().from(schema.errorEvent)).toHaveLength(2);
  await runDailyJob(t.db, new Date(Date.now() + 15 * 86_400_000));
  expect(await t.db.select().from(schema.errorEvent)).toHaveLength(0);
  expect(await groups()).toMatchObject([{ count: 2 }]);
});

it('drops reports for a site that was removed meanwhile', async () => {
  await handleMessage(deps(), JSON.stringify({ id: 'gone', kind: 'errors', siteId: 999_999, reports: [report('a')] }));
  expect(await groups()).toHaveLength(0);
  expect(await t.db.select().from(schema.handledMessage).where(eq(schema.handledMessage.id, 'gone'))).toHaveLength(0);
});
