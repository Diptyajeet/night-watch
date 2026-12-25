import { alertText, holdUntil, HOUR, MAX_TRIES, retryDelayMs, type AlertKind } from '@nw/core';
import { and, asc, eq, gt, lt, lte, or } from 'drizzle-orm';
import { inTransaction, type Db, type Tx } from './client.ts';
import { alert, setting, type Alert } from './schema.ts';

export interface NewAlert {
  kind: AlertKind;
  onceKey: string;
  text: string;
  siteId?: number;
  incidentId?: number;
}

/** Saves an alert to be sent later. A second one with the same key is ignored. Returns its id, or nothing. */
export async function saveAlert(tx: Tx | Db, values: NewAlert, now: Date): Promise<number[]> {
  const [result] = await tx.insert(alert).ignore().values({ ...values, createdAt: now, nextTryAt: now });
  return result.affectedRows ? [result.insertId] : [];
}

/** Longer than sending can take, and shorter than the queue waits before it delivers a message again. */
const LEASE_MS = 45_000;

/**
 * Decides whether an alert may go out now, and if so reserves it for this worker. Returns null when
 * there is nothing to do: already sent, not due, held back, or another worker has it.
 */
export async function claimAlert(db: Db, id: number, now: Date, webUrl: string): Promise<Alert | null> {
  return inTransaction(db, async (tx) => {
    // Locking the setting row makes workers decide one at a time, so the hourly limit is exact.
    const [settings] = await tx.select().from(setting).where(eq(setting.id, 1)).for('update');
    const [row] = await tx.select().from(alert).where(eq(alert.id, id)).for('update');
    if (!row) return null;
    const abandoned = row.status === 'sending' && row.leaseUntil! < now;
    if (!abandoned && (row.status !== 'pending' || row.nextTryAt > now)) return null;

    // An alert that already passed these limits once keeps its place while it is being retried.
    if (row.status === 'pending' && row.tries === 0) {
      const recent = await tx
        .select({ sentAt: alert.sentAt })
        .from(alert)
        .where(or(eq(alert.status, 'sending'), and(eq(alert.status, 'sent'), gt(alert.sentAt, new Date(now.getTime() - HOUR)))));
      const hold = holdUntil(row.kind, now, recent.map((r) => r.sentAt ?? now), {
        from: settings?.quietFrom ?? null,
        to: settings?.quietTo ?? null,
        letDownThrough: settings?.letDownThrough ?? true,
      });
      if (hold && row.kind === 'summary') {
        await tx.update(alert).set({ nextTryAt: hold }).where(eq(alert.id, id));
        return null;
      }
      if (hold) {
        await tx.update(alert).set({ status: 'held' }).where(eq(alert.id, id));
        const [summary] = await tx.select({ id: alert.id }).from(alert).where(and(eq(alert.kind, 'summary'), eq(alert.status, 'pending')));
        if (!summary)
          await tx.insert(alert).values({ kind: 'summary', onceKey: `summary:${id}`, text: '', createdAt: now, nextTryAt: hold });
        return null;
      }
      if (row.kind === 'summary') {
        const held = await tx.select({ text: alert.text }).from(alert).where(eq(alert.status, 'held')).orderBy(asc(alert.id));
        row.text = alertText.summary(held.map((h) => h.text), webUrl);
        await tx.update(alert).set({ status: 'summarised' }).where(eq(alert.status, 'held'));
      }
    }
    await tx.update(alert).set({ status: 'sending', leaseUntil: new Date(now.getTime() + LEASE_MS), text: row.text }).where(eq(alert.id, id));
    return row;
  });
}

export async function markSent(db: Db, id: number, channel: string, now: Date): Promise<void> {
  await db.update(alert).set({ status: 'sent', sentAt: now, channel, leaseUntil: null }).where(eq(alert.id, id));
}

/** Plans the next try and returns how long to wait, or null after giving up. */
export async function markFailed(db: Db, row: Pick<Alert, 'id' | 'tries'>, error: string, now: Date): Promise<number | null> {
  const tries = row.tries + 1;
  const wait = tries >= MAX_TRIES ? null : retryDelayMs(tries);
  await db
    .update(alert)
    .set({
      tries, lastError: error.slice(0, 300), leaseUntil: null,
      status: wait === null ? 'failed' : 'pending', nextTryAt: new Date(now.getTime() + (wait ?? 0)),
    })
    .where(eq(alert.id, row.id));
  return wait;
}

/** Alerts whose message was lost, whose worker died, or whose time has come. */
export async function dueAlerts(db: Db, now: Date): Promise<number[]> {
  const rows = await db
    .select({ id: alert.id })
    .from(alert)
    .where(or(and(eq(alert.status, 'pending'), lte(alert.nextTryAt, now)), and(eq(alert.status, 'sending'), lt(alert.leaseUntil, now))))
    .orderBy(asc(alert.id))
    .limit(50);
  return rows.map((r) => r.id);
}
