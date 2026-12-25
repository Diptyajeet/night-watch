import { HOUR, MINUTE, type Outcome } from '@nw/core';
import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import type { Db } from './client.ts';
import { checkResult, incident } from './schema.ts';

export type BriefCheck = { at: Date; outcome: Outcome; totalMs: number };

export const recentChecksQuery = (db: Db, siteIds: number[], since: Date) =>
  db
    .select({ siteId: checkResult.siteId, at: checkResult.checkedAt, outcome: checkResult.outcome, totalMs: checkResult.totalMs })
    .from(checkResult)
    .where(and(inArray(checkResult.siteId, siteIds), gte(checkResult.slotAt, since)))
    .orderBy(asc(checkResult.siteId), desc(checkResult.slotAt));

/** Each site's checks since a moment, newest first. */
export async function recentChecks(db: Db, siteIds: number[], since: Date): Promise<Map<number, BriefCheck[]>> {
  const found = new Map<number, BriefCheck[]>(siteIds.map((id) => [id, []]));
  if (siteIds.length) for (const { siteId, ...check } of await recentChecksQuery(db, siteIds, since)) found.get(siteId)!.push(check);
  return found;
}

export const SPEED_RANGES = { day: { length: 24 * HOUR, step: 5 * MINUTE }, week: { length: 168 * HOUR, step: HOUR }, month: { length: 720 * HOUR, step: 4 * HOUR } };
export type SpeedRange = keyof typeof SPEED_RANGES;

/** Speed over time, averaged into steps so that a month is as quick to draw as a day. */
export function speedQuery(db: Db, siteId: number, range: SpeedRange, now: Date) {
  const { length, step } = SPEED_RANGES[range];
  const bucket = sql<number>`FLOOR(TIMESTAMPDIFF(SECOND, '1970-01-01', ${checkResult.slotAt}) / ${sql.raw(String(step / 1000))})`.mapWith(Number);
  const isUp = sql`${checkResult.outcome} IN ('up', 'asleep')`;
  return db
    .select({
      bucket: bucket.as('bucket'),
      averageMs: sql<number | null>`ROUND(AVG(CASE WHEN ${isUp} THEN ${checkResult.totalMs} END))`.mapWith(Number),
      slowestMs: sql<number | null>`MAX(CASE WHEN ${isUp} THEN ${checkResult.totalMs} END)`.mapWith(Number),
      failed: sql<number>`SUM(${checkResult.outcome} = 'down')`.mapWith(Number),
    })
    .from(checkResult)
    .where(and(eq(checkResult.siteId, siteId), gte(checkResult.slotAt, new Date(now.getTime() - length))))
    .groupBy(sql`bucket`)
    .orderBy(sql`bucket`);
}

export async function speedOf(db: Db, siteId: number, range: SpeedRange, now: Date) {
  const { step } = SPEED_RANGES[range];
  return (await speedQuery(db, siteId, range, now)).map(({ bucket, ...rest }) => ({ at: new Date(bucket * step), ...rest }));
}

/** The checks from just before an incident until just after it. */
export const checksAround = (db: Db, siteId: number, from: Date, to: Date) =>
  db
    .select()
    .from(checkResult)
    .where(and(eq(checkResult.siteId, siteId), gte(checkResult.slotAt, new Date(from.getTime() - 15 * MINUTE)), lte(checkResult.slotAt, new Date(to.getTime() + 15 * MINUTE))))
    .orderBy(asc(checkResult.slotAt))
    .limit(200);

export const incidentsQuery = (db: Db, siteId: number | null, limit = 50) => {
  const all = db.select().from(incident).$dynamic();
  return (siteId === null ? all : all.where(eq(incident.siteId, siteId))).orderBy(desc(incident.startedAt)).limit(limit);
};
