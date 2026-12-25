import { randomBytes } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { inTransaction, type Db } from './client.ts';
import { alert, checkResult, dailySummary, errorEvent, errorGroup, incident, intakeUsage, site, type Site } from './schema.ts';

export const newPublicKey = (): string => `nw_${randomBytes(16).toString('hex')}`;

export type NewSite = Pick<Site, 'name' | 'url'> &
  Partial<Pick<Site, 'intervalMinutes' | 'timeoutMs' | 'slowMs' | 'requiredText' | 'sleeps' | 'onStatusPage'>>;

export async function addSite(db: Db, values: NewSite, now = new Date()): Promise<number> {
  const [row] = await db.insert(site).values({ ...values, publicKey: newPublicKey(), createdAt: now }).$returningId();
  return row!.id;
}

export async function listSites(db: Db): Promise<Site[]> {
  return db.select().from(site).orderBy(site.id);
}

export const isPaused = (s: Pick<Site, 'pausedUntil'>, now: Date): boolean => s.pausedUntil !== null && s.pausedUntil > now;

/** Removes a site and everything known about it. */
export async function removeSite(db: Db, id: number): Promise<void> {
  await inTransaction(db, async (tx) => {
    await tx.select({ id: site.id }).from(site).where(eq(site.id, id)).for('update');
    const groups = tx.select({ id: errorGroup.id }).from(errorGroup).where(eq(errorGroup.siteId, id));
    await tx.delete(errorEvent).where(inArray(errorEvent.groupId, groups));
    for (const table of [errorGroup, checkResult, dailySummary, incident, alert, intakeUsage])
      await tx.delete(table).where(eq(table.siteId, id));
    await tx.delete(site).where(eq(site.id, id));
  });
}
