import { DAY, HOUR, MINUTE, ruleFor, slotOf } from '@nw/core';
import type { Db } from './client.ts';
import { checkResult, incident, site, type Site } from './schema.ts';
import { eq } from 'drizzle-orm';

/** A repeatable stand-in for chance, so made-up history is the same every time. */
export function chance(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/**
 * Made-up checks for one site: normal days, slower evenings, a few short outages and one gap with no
 * data. For screenshots and speed tests only.
 */
export async function addDemoHistory(db: Db, s: Site, days: number, now: Date): Promise<{ checks: number; incidents: number }> {
  const random = chance(s.id * 7919);
  const step = s.intervalMinutes * MINUTE;
  const start = slotOf(new Date(now.getTime() - days * DAY), step).getTime();
  const end = slotOf(now, step).getTime() - step;
  const outages = Array.from({ length: 2 + Math.floor(random() * 3) }, () => {
    const from = start + random() * (end - start - 6 * HOUR);
    return { from, to: from + (20 + random() * 200) * MINUTE };
  });
  const gap = start + (end - start) * 0.4;
  const usual = s.sleeps ? 45_000 : 120 + random() * 250;
  const rows: (typeof checkResult.$inferInsert)[] = [];
  for (let at = start; at <= end; at += step) {
    if (at > gap && at < gap + 1.5 * DAY) continue;
    const down = outages.some((o) => at >= o.from && at < o.to);
    const evening = 1 + 0.5 * Math.max(0, Math.sin(((at % DAY) / DAY) * 2 * Math.PI));
    const totalMs = Math.round(down ? 90 + random() * 60 : usual * evening * (0.85 + random() * 0.4) * (random() < 0.01 ? 4 : 1));
    rows.push({
      siteId: s.id, slotAt: new Date(at), checkedAt: new Date(at + 1500), totalMs, firstByteMs: Math.round(totalMs * 0.8), tries: down ? 2 : 1,
      outcome: down ? 'down' : s.sleeps ? 'asleep' : 'up', statusCode: down ? 500 : 200, failureType: down ? 'status' : null, detail: down ? 'Answered 500' : null,
    });
  }
  for (let i = 0; i < rows.length; i += 2000) await db.insert(checkResult).ignore().values(rows.slice(i, i + 2000));

  // The incidents those outages would have caused.
  const { downAfter } = ruleFor(s.intervalMinutes);
  let incidents = 0;
  for (const o of outages) {
    const failed = rows.filter((r) => r.outcome === 'down' && r.slotAt.getTime() >= o.from && r.slotAt.getTime() < o.to);
    if (failed.length < downAfter) continue;
    const endedAt = new Date(failed.at(-1)!.checkedAt.getTime() + step);
    await db.insert(incident).values({
      siteId: s.id, startedAt: failed[0]!.checkedAt, openedAt: failed[downAfter - 1]!.checkedAt, endedAt, closedAt: new Date(endedAt.getTime() + step),
      failureType: 'status', statusCode: 500, saw: 'Answered 500',
    });
    incidents++;
  }
  await db.update(site).set({ okStreak: 5, lastCheckedAt: new Date(end + 1500) }).where(eq(site.id, s.id));
  return { checks: rows.length, incidents };
}
