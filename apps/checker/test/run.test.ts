import { MINUTE, slotOf, type QueueMessage } from '@nw/core';
import { addSite, claimSlot, listSites, schema } from '@nw/db';
import { createTestDatabase, type TestDatabase } from '@nw/db/testing';
import { startNaughtySite, type NaughtySite } from '@nw/naughty';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { openPage } from '../src/open-page.ts';
import { runChecks } from '../src/run.ts';

let t: TestDatabase;
let naughty: NaughtySite;
const sent: QueueMessage[] = [];
const queue = { send: async (m: QueueMessage) => void sent.push(m), deadCount: async () => 0 };
let clock: Date;

beforeAll(async () => {
  [t, naughty] = await Promise.all([createTestDatabase(), startNaughtySite()]);
});
afterAll(async () => void (await Promise.all([t.drop(), naughty.close()])));
beforeEach(async () => {
  for (const table of [schema.site, schema.checkResult, schema.incident, schema.alert]) await t.db.delete(table);
  sent.length = 0;
  clock = new Date('2026-12-25T00:00:00Z');
});

// A "minute" lasts 3 ms for waiting between tries, while slots follow the clock set by the test.
const run = (open?: typeof openPage) =>
  runChecks({
    db: t.db, queue, now: () => clock, ...(open ? { open } : {}),
    config: { webUrl: 'http://dash', repoUrl: 'http://repo', allowPrivateHosts: [`localhost:${naughty.port}`], minuteMs: 3 },
  });
// Long enough that a busy computer does not turn a quick answer into a timeout.
const PATIENCE = 2000;
const add = (name: string, more = {}) => addSite(t.db, { name, url: `${naughty.url}/site/${name}`, timeoutMs: PATIENCE, ...more });
const next = () => void (clock = new Date(clock.getTime() + 5 * MINUTE));
const results = () => t.db.select().from(schema.checkResult);
const alerts = async () => (await t.db.select().from(schema.alert)).map((a) => a.kind);

describe('a run', () => {
  it('saves every failure type, and one hanging site does not delay the others', async () => {
    const expected = { ok: null, error: 'status', loop: 'status', hang: 'timeout', half: 'connect', 'wrong-text': 'content' } as const;
    const ids = new Map<number, keyof typeof expected>();
    for (const mode of Object.keys(expected) as (keyof typeof expected)[]) {
      naughty.setMode(mode, mode);
      ids.set(await add(mode, { requiredText: 'Welcome' }), mode);
    }
    ids.set(await add('dns', { url: 'http://nope.invalid/' }), 'dns' as never);
    const savedAt = new Map<string, number>();
    const start = Date.now();
    const poll = setInterval(async () => {
      for (const r of await results()) if (!savedAt.has(ids.get(r.siteId)!)) savedAt.set(ids.get(r.siteId)!, Date.now() - start);
    }, 20);
    await run();
    clearInterval(poll);
    const rows = await results();
    expect(rows).toHaveLength(7);
    for (const r of rows) expect(r.failureType).toBe({ ...expected, dns: 'dns' }[ids.get(r.siteId)!]);
    // The hanging site is given up on twice. The others must be saved before even the first time.
    for (const quick of ['ok', 'error', 'loop', 'half', 'wrong-text']) expect(savedAt.get(quick), quick).toBeLessThan(PATIENCE);
  });

  it('tries a failed check again before believing it', async () => {
    const id = await add('flaky');
    let calls = 0;
    await run(async (...args) => {
      const { openPage } = await import('../src/open-page.ts');
      return calls++ ? openPage(...args) : { ok: false, statusCode: 500, totalMs: 1, firstByteMs: 1, failureType: 'status', detail: '', certificateEndsAt: null };
    });
    expect(await results()).toMatchObject([{ siteId: id, outcome: 'up', tries: 2 }]);
  });

  it('never checks a site twice for one slot, however many runs overlap', async () => {
    naughty.hits.clear();
    await add('once');
    await Promise.all(Array.from({ length: 8 }, () => run()));
    expect(naughty.hits.get('/site/once')).toBe(1);
    expect(await results()).toHaveLength(1);
    const [site] = await listSites(t.db);
    expect(await claimSlot(t.db, site!.id, site!.claimedSlot!)).toBe(false);
  });

  it('skips a paused site', async () => {
    const id = await add('paused');
    await t.db.update(schema.site).set({ pausedUntil: new Date(clock.getTime() + MINUTE) }).where(eq(schema.site.id, id));
    await run();
    expect(await results()).toHaveLength(0);
  });

  it('calls a sleeping site that wakes slowly "asleep", and tries it three times before "down"', async () => {
    await add('sleepy', { sleeps: true, intervalMinutes: 1440 });
    const page = { statusCode: 200, firstByteMs: 1, failureType: null, detail: null, certificateEndsAt: null };
    await run(async () => ({ ...page, ok: true, totalMs: 48_000 }));
    expect(await results()).toMatchObject([{ outcome: 'asleep' }]);
    expect(await alerts()).toEqual([]);
    clock = new Date(clock.getTime() + 1440 * MINUTE);
    await run(async () => ({ ...page, ok: false, totalMs: 120_000, failureType: 'timeout' }));
    expect((await results()).at(-1)).toMatchObject({ outcome: 'down', tries: 3 });
    expect(await alerts()).toEqual(['down']);
  });

  it('opens a daily site once a day, though runs happen every five minutes', async () => {
    const real = { webUrl: '', repoUrl: '', allowPrivateHosts: [`localhost:${naughty.port}`], minuteMs: MINUTE };
    await add('render', { intervalMinutes: 1440 });
    naughty.hits.clear();
    for (let i = 0; i < 288; i++, next()) await runChecks({ db: t.db, queue, now: () => clock, config: real });
    expect(naughty.hits.get('/site/render')).toBe(1);
    await runChecks({ db: t.db, queue, now: () => clock, config: real });
    expect(naughty.hits.get('/site/render')).toBe(2);
  }, 120_000);
});

describe('when every site fails', () => {
  const broken = async () => ({ ok: false, statusCode: null, totalMs: 1, firstByteMs: null, failureType: 'dns' as const, detail: null, certificateEndsAt: null });
  it('opens one checker problem, not one for each site, and closes it again', async () => {
    for (const name of ['a', 'b', 'c', 'd']) await add(name);
    for (let i = 0; i < 4; i++, next()) await run(broken);
    expect(await alerts()).toEqual(['checker_problem']);
    expect((await results()).every((r) => r.outcome === 'unknown')).toBe(true);
    await run();
    expect(await alerts()).toEqual(['checker_problem', 'checker_recovered']);
    expect((await listSites(t.db)).every((s) => !s.isDown && s.failStreak === 0)).toBe(true);
  });

  it('asks sites that were not due before blaming itself', async () => {
    for (const name of ['a', 'b', 'c']) await add(name);
    const other = await add('other', { url: `${naughty.url}/site/other`, intervalMinutes: 15 });
    await claimSlot(t.db, other, slotOf(clock, 15 * 3));
    const hostDown: typeof openPage = async (url) => (url.endsWith('other') ? { ...(await broken()), ok: true, failureType: null } : broken());
    for (let i = 0; i < 3; i++) {
      await run(hostDown);
      clock = new Date(clock.getTime() + 15);
      await claimSlot(t.db, other, slotOf(clock, 15 * 3));
    }
    expect(await alerts()).toEqual(['down', 'down', 'down']);
  });
});
