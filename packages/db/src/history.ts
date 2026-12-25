import { addDays, DAY, dayOf, startOfDay, summariseDay, type DayTotals } from '@nw/core';
import { and, asc, eq, gte, inArray, lt, max, min, sql } from 'drizzle-orm';
import type { Db } from './client.ts';
import { checkResult, dailySummary, errorEvent, handledMessage, intakeUsage, ownerSession, site } from './schema.ts';

export const KEEP_CHECKS_DAYS = 30;
export const KEEP_EVENTS_DAYS = 14;

export type Day = DayTotals & { day: string };

const byDay = (rows: { slotAt: Date; outcome: 'up' | 'asleep' | 'down' | 'unknown'; totalMs: number }[]): Day[] => {
  const days = new Map<string, typeof rows>();
  for (const row of rows) {
    const day = dayOf(row.slotAt);
    const list = days.get(day);
    if (list) list.push(row);
    else days.set(day, [row]);
  }
  return [...days].map(([day, list]) => ({ day, ...summariseDay(list) }));
};

const rawDays = async (db: Db, siteId: number, fromDay: string, beforeDay: string): Promise<Day[]> =>
  byDay(
    await db
      .select({ slotAt: checkResult.slotAt, outcome: checkResult.outcome, totalMs: checkResult.totalMs })
      .from(checkResult)
      .where(and(eq(checkResult.siteId, siteId), gte(checkResult.slotAt, startOfDay(fromDay)), lt(checkResult.slotAt, startOfDay(beforeDay))))
      .orderBy(asc(checkResult.slotAt)),
  );

/**
 * The daily job. Every finished day becomes one row per site, worked out again from the start each
 * time, so a second run writes the same values. Raw checks are deleted only by whole days, and only
 * once their summary exists.
 */
export async function runDailyJob(db: Db, now: Date): Promise<{ days: number; deletedChecks: number }> {
  const today = dayOf(now);
  const oldestKept = addDays(today, -KEEP_CHECKS_DAYS);
  let days = 0;
  let deletedChecks = 0;

  for (const { id } of await db.select({ id: site.id }).from(site)) {
    const [last] = await db.select({ day: max(dailySummary.day) }).from(dailySummary).where(eq(dailySummary.siteId, id));
    const [first] = await db.select({ at: min(checkResult.slotAt) }).from(checkResult).where(eq(checkResult.siteId, id));
    if (!first?.at) continue;
    const firstRaw = dayOf(first.at);
    // The latest summary is done again too, in case a check arrived after it. Older ones may have lost their raw checks.
    const from = last?.day && last.day > firstRaw ? last.day : firstRaw;
    for (const { day, ...totals } of await rawDays(db, id, from, today)) {
      if (last?.day && day < last.day) continue;
      await db.insert(dailySummary).values({ siteId: id, day, ...totals }).onDuplicateKeyUpdate({ set: totals });
      days++;
    }
    deletedChecks += await deleteInParts(() =>
      db.delete(checkResult).where(and(eq(checkResult.siteId, id), lt(checkResult.slotAt, startOfDay(oldestKept)))).limit(5000),
    );
  }

  const ago = (n: number) => new Date(now.getTime() - n * DAY);
  await deleteInParts(() => db.delete(errorEvent).where(lt(errorEvent.receivedAt, ago(KEEP_EVENTS_DAYS))).limit(5000));
  // The queue keeps a message for 4 days at most, so an id this old can never be needed again.
  await deleteInParts(() => db.delete(handledMessage).where(lt(handledMessage.handledAt, ago(KEEP_EVENTS_DAYS))).limit(5000));
  await db.delete(intakeUsage).where(and(sql`${intakeUsage.period} LIKE 'm:%'`, lt(intakeUsage.period, `m:${ago(1).toISOString()}`)));
  await db.delete(ownerSession).where(lt(ownerSession.expiresAt, now));
  return { days, deletedChecks };
}

async function deleteInParts(part: () => Promise<[{ affectedRows: number }, unknown]>): Promise<number> {
  let total = 0;
  for (;;) {
    const [{ affectedRows }] = await part();
    total += affectedRows;
    if (affectedRows < 5000) return total;
  }
}

/** Finished days from the summaries, and later ones from raw checks. Days without checks are left out. */
export async function dayHistory(db: Db, siteIds: number[], now: Date, daysBack = 90): Promise<Map<number, Day[]>> {
  const history = new Map<number, Day[]>(siteIds.map((id) => [id, []]));
  if (!siteIds.length) return history;
  const today = dayOf(now);
  const from = addDays(today, 1 - daysBack);
  const summaries = await db
    .select()
    .from(dailySummary)
    .where(and(inArray(dailySummary.siteId, siteIds), gte(dailySummary.day, from)))
    .orderBy(asc(dailySummary.day));
  for (const { siteId, ...day } of summaries) history.get(siteId)!.push(day);
  await Promise.all(
    siteIds.map(async (id) => {
      const days = history.get(id)!;
      const last = days.at(-1)?.day;
      days.push(...(await rawDays(db, id, last ? addDays(last, 1) : from, addDays(today, 1))));
    }),
  );
  return history;
}
