import { createHash } from 'node:crypto';
import { alertText, cleanReport, DAY, groupingKey, type ErrorReport } from '@nw/core';
import { and, count, eq, sql } from 'drizzle-orm';
import { saveAlert } from './alerts.ts';
import { inTransaction, isDuplicate, NotYet, tryAgain, type Db } from './client.ts';
import { errorEvent, errorGroup, handledMessage, intakeUsage, site } from './schema.ts';

const MAX_EXAMPLES = 20;

type CleanReport = Omit<ErrorReport, 'at'> & { at: Date };

/** A browser's clock can be badly wrong. Then the time of arrival is a better answer. */
function believableTime(at: string, now: Date): Date {
  const date = new Date(at);
  return Math.abs(date.getTime() - now.getTime()) < DAY ? date : now;
}

/**
 * Saves one queue message of error reports. The message id is saved in the same transaction as the
 * counts, so a second delivery finds the id and changes nothing. Returns the alerts to announce.
 */
export async function saveReports(db: Db, messageId: string, siteId: number, reports: ErrorReport[], now: Date, webUrl: string): Promise<number[]> {
  const [owner] = await db.select({ name: site.name, url: site.url }).from(site).where(eq(site.id, siteId));
  if (!owner) return []; // The site was removed while the message waited.
  const origins = [new URL(owner.url).origin];

  const groups = new Map<string, CleanReport[]>();
  for (const raw of reports) {
    const report = { ...cleanReport(raw), at: believableTime(raw.at, now) };
    const fingerprint = createHash('sha256').update(groupingKey(report, origins)).digest('hex');
    groups.set(fingerprint, [...(groups.get(fingerprint) ?? []), report]);
  }

  try {
    return await inTransaction(db, async (tx) => {
      await tx.insert(handledMessage).values({ id: messageId, handledAt: now });
      const alerts: number[] = [];
      // Always the same order, so two messages about the same groups cannot block each other.
      for (const [fingerprint, items] of [...groups].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const first = items[0]!;
        const find = () =>
          tx
            .select()
            .from(errorGroup)
            .where(and(eq(errorGroup.siteId, siteId), eq(errorGroup.fingerprint, fingerprint)))
            .for('update');
        // Look first, insert only if it is missing. "Insert or ignore" on an existing row takes a shared
        // lock, and two transactions that both hold one and both want to write would block each other.
        let [group] = await find();
        let isNew = false;
        if (!group) {
          const [inserted] = await tx.insert(errorGroup).ignore().values({
            siteId, fingerprint, type: first.type, message: first.message.slice(0, 500), firstSeen: first.at, lastSeen: first.at,
          });
          isNew = inserted.affectedRows === 1;
          [group] = await find();
          // Another transaction is creating the same group and is not finished.
          if (!group) throw new NotYet();
        }
        const id = group.id;
        const cameBack = group.state === 'resolved';
        const newest = new Date(Math.max(group.lastSeen.getTime(), ...items.map((i) => i.at.getTime())));
        await tx
          .update(errorGroup)
          .set({ count: sql`${errorGroup.count} + ${items.length}`, lastSeen: newest, ...(cameBack ? { state: 'open' as const, cameBack: true } : {}) })
          .where(eq(errorGroup.id, id));

        const [kept] = await tx.select({ n: count() }).from(errorEvent).where(eq(errorEvent.groupId, id));
        const examples = items.slice(0, Math.max(0, MAX_EXAMPLES - kept!.n));
        if (examples.length)
          await tx.insert(errorEvent).values(examples.map(({ message, stack, url, at }) => ({ groupId: id, message, stack, url, happenedAt: at, receivedAt: now })));

        const title = `${first.type}: ${first.message}`.slice(0, 200);
        const link = `${webUrl}/errors/${id}`;
        if (isNew)
          alerts.push(...(await saveAlert(tx, { kind: 'new_error', siteId, onceKey: `group:${id}:new`, text: alertText.newError(owner.name, title, link) }, now)));
        else if (cameBack)
          alerts.push(...(await saveAlert(tx, { kind: 'error_back', siteId, onceKey: `group:${id}:back:${messageId}`, text: alertText.errorBack(owner.name, title, link) }, now)));
      }
      return alerts;
    });
  } catch (error) {
    if (isDuplicate(error)) return [];
    throw error;
  }
}

/**
 * Adds to a counter and returns the total just after this addition, in one statement. Adding and then
 * reading would show each of many simultaneous requests the total of all of them.
 */
export async function useAllowance(db: Db, siteId: number, period: string, reports: number): Promise<number> {
  const [result] = await tryAgain(() =>
    db
      .insert(intakeUsage)
      .values({ siteId, period, used: reports })
      // LAST_INSERT_ID(x) hands x back to this connection as the "new id".
      .onDuplicateKeyUpdate({ set: { used: sql`LAST_INSERT_ID(${intakeUsage.used} + ${reports})` } }),
  );
  return result.affectedRows === 1 ? reports : result.insertId;
}

export async function addDropped(db: Db, siteId: number, period: string, reports: number): Promise<void> {
  await tryAgain(() =>
    db
      .insert(intakeUsage)
      .values({ siteId, period, dropped: reports })
      .onDuplicateKeyUpdate({ set: { dropped: sql`${intakeUsage.dropped} + ${reports}` } }),
  );
}
