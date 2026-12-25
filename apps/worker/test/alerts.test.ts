import { HOUR, MINUTE, type AlertKind } from '@nw/core';
import { addSite, dueAlerts, recordCheck, saveAlert, schema, type CheckOutcome } from '@nw/db';
import { createTestDatabase, type TestDatabase } from '@nw/db/testing';
import { startNaughtySite, type NaughtySite } from '@nw/naughty';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { handleMessage, type WorkerDeps } from '../src/handle.ts';

let t: TestDatabase;
let naughty: NaughtySite;
let clock: Date;
const queued: { id: number; delayMs: number }[] = [];

beforeAll(async () => void ([t, naughty] = await Promise.all([createTestDatabase(), startNaughtySite()])));
afterAll(async () => void (await Promise.all([t.drop(), naughty.close()])));
beforeEach(async () => {
  for (const table of [schema.site, schema.incident, schema.alert, schema.checkResult]) await t.db.delete(table);
  await t.db.update(schema.setting).set({ quietFrom: null, quietTo: null });
  naughty.messages.length = 0;
  naughty.failTelegram(0);
  queued.length = 0;
  clock = new Date('2026-12-25T08:35:00Z');
});

const deps = (more: Partial<WorkerDeps> = {}): WorkerDeps => ({
  db: t.db,
  now: () => clock,
  queue: { send: async (m, delayMs = 0) => void (m.kind === 'alert' && queued.push({ id: m.alertId, delayMs })), deadCount: async () => 0 },
  config: { webUrl: 'http://dash', telegramToken: 'x', telegramChatId: '1', telegramApiUrl: `${naughty.url}/telegram`, discordWebhookUrl: `${naughty.url}/discord` },
  ...more,
});
const deliver = (id: number, d = deps()) => handleMessage(d, JSON.stringify({ id: `alert-${id}`, kind: 'alert', alertId: id }));
const add = async (kind: AlertKind, text: string) => (await saveAlert(t.db, { kind, onceKey: text, text }, clock))[0]!;
const wait = (ms: number) => void (clock = new Date(clock.getTime() + ms));
const texts = () => naughty.messages.map((m) => m.text.split('\n')[0]);

const good: CheckOutcome = { outcome: 'up', statusCode: 200, totalMs: 100, firstByteMs: 50, failureType: null, detail: null, tries: 1, certificateEndsAt: null };
const bad: CheckOutcome = { ...good, outcome: 'down', statusCode: 500, failureType: 'status' };

describe('one incident', () => {
  it('sends one message when it opens and one when it closes', async () => {
    const site = await addSite(t.db, { name: 'Atelier', url: 'https://a.example' }, clock);
    const alerts: number[] = [];
    for (const result of [good, bad, bad, bad, bad, good, good, good]) {
      alerts.push(...(await recordCheck(t.db, site, clock, clock, result, 'http://dash')));
      wait(5 * MINUTE);
    }
    for (const id of alerts) for (let i = 0; i < 5; i++) await deliver(id);
    expect(naughty.messages.map((m) => m.text)).toEqual([
      expect.stringMatching(/^DOWN: Atelier\nAnswered 500 three times since 14:10 IST\.\nOpen: http:\/\/dash\/incidents\/\d+$/),
      expect.stringMatching(/^UP AGAIN: Atelier\nIt was down for 20 minutes\./),
    ]);
  });

  it('survives a worker that dies before sending', async () => {
    const id = await add('down', 'DOWN: A');
    // This worker takes the alert and is never heard of again.
    void deliver(id, deps({ send: () => new Promise(() => undefined) }));
    await expect.poll(async () => (await t.db.select().from(schema.alert))[0]!.status).toBe('sending');
    await deliver(id);
    expect(texts()).toEqual([]);
    wait(46_000);
    expect(await dueAlerts(t.db, clock)).toEqual([id]);
    await deliver(id);
    await deliver(id);
    expect(texts()).toEqual(['DOWN: A']);
  });

  it('sends once when 50 workers get the message together', async () => {
    const id = await add('down', 'DOWN: B');
    await Promise.all(Array.from({ length: 50 }, () => deliver(id)));
    expect(texts()).toEqual(['DOWN: B']);
  });
});

describe('when sending fails', () => {
  it('tries Telegram again with growing gaps, then uses Discord', async () => {
    naughty.failTelegram(99);
    const id = await add('down', 'DOWN: C');
    for (let i = 0; i < 4; i++) {
      await deliver(id);
      wait(queued.at(-1)?.delayMs ?? 0);
    }
    expect(queued.map((q) => q.delayMs)).toEqual([30_000, 60_000, 120_000]);
    expect(naughty.messages).toEqual([{ channel: 'discord', text: 'DOWN: C' }]);
  });
  it('never puts the bot token in the saved error', async () => {
    const id = await add('down', 'DOWN: D');
    const d = deps();
    await deliver(id, { ...d, config: { ...d.config, telegramToken: 'SECRET', telegramApiUrl: 'http://127.0.0.1:9' } });
    expect((await t.db.select().from(schema.alert))[0]).toMatchObject({ status: 'pending', lastError: 'Telegram could not be reached' });
  });
});

describe('limits', () => {
  it('sends 10 in an hour, then one summary of the rest', async () => {
    const ids: number[] = [];
    for (let i = 0; i < 25; i++) ids.push(await add('down', `DOWN: ${i}`));
    await Promise.all(ids.map((id) => deliver(id)));
    expect(naughty.messages).toHaveLength(10);
    expect(await dueAlerts(t.db, clock)).toEqual([]);
    wait(HOUR + 2000);
    const due = await dueAlerts(t.db, clock);
    expect(due).toHaveLength(1);
    await deliver(due[0]!);
    expect(naughty.messages).toHaveLength(11);
    expect(naughty.messages[10]!.text).toMatch(/^SUMMARY: 15 messages were held back\n- DOWN: /);
    expect(await dueAlerts(t.db, new Date(clock.getTime() + 9 * HOUR))).toEqual([]);
  });

  it('keeps room for "site down" during a burst of errors', async () => {
    for (let i = 0; i < 12; i++) await deliver(await add('new_error', `NEW ERROR: ${i}`));
    await deliver(await add('down', 'DOWN: E'));
    expect(texts()).toHaveLength(8);
    expect(texts()).toContain('DOWN: E');
  });

  it('is silent in quiet hours except for "site down"', async () => {
    await t.db.update(schema.setting).set({ quietFrom: '14:00', quietTo: '15:00', letDownThrough: true });
    await deliver(await add('new_error', 'NEW ERROR: q'));
    await deliver(await add('down', 'DOWN: q'));
    expect(texts()).toEqual(['DOWN: q']);
    wait(56 * MINUTE);
    for (const id of await dueAlerts(t.db, clock)) await deliver(id);
    expect(naughty.messages.at(-1)!.text).toContain('- NEW ERROR: q');
  });
});
