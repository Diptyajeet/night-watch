import { addDays, dayOf, HOUR, startOfDay, uptimeOf } from '@nw/core';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDemoHistory, addSite, dayHistory, listSites, recentChecksQuery, runDailyJob, schema, speedQuery } from '../src/index.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing.ts';

let t: TestDatabase;
const now = new Date('2026-12-25T10:00:00Z');
let ids: number[];

beforeAll(async () => {
  t = await createTestDatabase();
  for (let i = 0; i < 10; i++) await addSite(t.db, { name: `S${i}`, url: `https://s${i}.example`, intervalMinutes: i < 6 ? 5 : 15 });
  for (let i = 0; i < 2; i++) await addSite(t.db, { name: `R${i}`, url: `https://r${i}.example`, intervalMinutes: 1440, sleeps: true });
  const sites = await listSites(t.db);
  ids = sites.map((s) => s.id);
  await Promise.all(sites.map((s) => addDemoHistory(t.db, s, 90, now)));
}, 120_000);
afterAll(() => t.drop());

const history = async () => [...(await dayHistory(t.db, ids, now))];
const uptimes = async (days: number) => (await history()).map(([, list]) => uptimeOf(list.filter((d) => d.day > addDays(dayOf(now), -days))));
const count = async (table: 'check_result' | 'daily_summary') => Number(((await t.db.execute(sql.raw(`SELECT COUNT(*) AS n FROM ${table}`)))[0] as unknown as { n: number }[])[0]!.n);

describe('the daily job', () => {
  it('gives the same history and uptime before and after raw checks are deleted, however often it runs', async () => {
    const before = await history();
    const uptimeBefore = await Promise.all([7, 30, 90].map(uptimes));
    expect(before[0]![1].length).toBeGreaterThan(85);

    const first = await runDailyJob(t.db, now);
    expect(first.deletedChecks).toBeGreaterThan(50_000);
    const [checks, summaries] = [await count('check_result'), await count('daily_summary')];
    expect(await history()).toEqual(before);
    expect(await Promise.all([7, 30, 90].map(uptimes))).toEqual(uptimeBefore);

    const saved = await t.db.select().from(schema.dailySummary);
    expect((await runDailyJob(t.db, now)).deletedChecks).toBe(0);
    await Promise.all([runDailyJob(t.db, now), runDailyJob(t.db, now)]);
    expect([await count('check_result'), await count('daily_summary')]).toEqual([checks, summaries]);
    expect(await t.db.select().from(schema.dailySummary)).toEqual(saved);
    expect(await history()).toEqual(before);
  }, 120_000);

  it('keeps 30 days of raw checks', async () => {
    const [row] = await t.db.select({ first: sql<string>`MIN(${schema.checkResult.slotAt})` }).from(schema.checkResult);
    expect(new Date(`${row!.first}Z`).getTime()).toBeGreaterThanOrEqual(startOfDay(addDays(dayOf(now), -30)).getTime());
  });

  it('leaves days without checks out, instead of calling them up', async () => {
    const [, days] = (await history())[0]!;
    const known = new Set(days.map((d) => d.day));
    const all = Array.from({ length: 90 }, (_, i) => addDays(dayOf(now), -i));
    expect(all.filter((d) => !known.has(d)).length).toBeGreaterThan(0);
  });
});

it('reads 90 days for 12 sites quickly', async () => {
  await history();
  const start = performance.now();
  await history();
  const took = performance.now() - start;
  console.log(`MEASURED 90 days for 12 sites: ${Math.round(took)} ms`);
  expect(took).toBeLessThan(1000);
});

it('uses the site and time key for the dashboard queries', async () => {
  await t.db.execute(sql.raw('ANALYZE TABLE check_result'));
  const queries = { recent: recentChecksQuery(t.db, ids, new Date(now.getTime() - 48 * HOUR)), speed: speedQuery(t.db, ids[0]!, 'week', now) };
  for (const [name, query] of Object.entries(queries)) {
    const { sql: text, params } = query.toSQL();
    const [plan] = await t.pool.query(`EXPLAIN ${text}`, params);
    const shown = JSON.stringify(plan);
    console.log(`EXPLAIN ${name}: ${shown.slice(0, 700)}`);
    expect(shown, name).toMatch(/TableRangeScan|"type":"range".*"key":"PRIMARY"/);
    expect(shown, name).not.toMatch(/FullScan|"type":"ALL"/);
  }
});

