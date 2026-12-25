import {
  alertText, applyCheck, DAY, describeFailure, NEW_HEALTH, ruleFor,
  type FailureType, type Outcome,
} from '@nw/core';
import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { saveAlert } from './alerts.ts';
import { inTransaction, type Db } from './client.ts';
import { checkResult, incident, setting, site, type Site } from './schema.ts';
import { isPaused } from './sites.ts';

export interface CheckOutcome {
  outcome: Outcome;
  statusCode: number | null;
  totalMs: number;
  firstByteMs: number | null;
  failureType: FailureType | null;
  detail: string | null;
  tries: number;
  certificateEndsAt: Date | null;
}

/** Takes a time slot for one site. Only one run can win, so overlapping runs never check a site twice. */
export async function claimSlot(db: Db, siteId: number, slot: Date): Promise<boolean> {
  const [result] = await db
    .update(site)
    .set({ claimedSlot: slot })
    .where(and(eq(site.id, siteId), or(isNull(site.claimedSlot), lt(site.claimedSlot, slot))));
  return result.affectedRows === 1;
}

const CERTIFICATE_WARNING = 14 * DAY;

/**
 * Saves one check and everything that follows from it. The incident and its alert are saved in the
 * same transaction, so a crash can never leave one without the other. Returns the alerts to announce.
 */
export async function recordCheck(db: Db, siteId: number, slotAt: Date, at: Date, result: CheckOutcome, webUrl: string): Promise<number[]> {
  const { certificateEndsAt, ...check } = result;
  return inTransaction(db, async (tx) => {
    // The lock makes two results for one site take turns.
    const [current] = await tx.select().from(site).where(eq(site.id, siteId)).for('update');
    if (!current || isPaused(current, at)) return [];
    await tx.insert(checkResult).values({ ...check, siteId, slotAt, checkedAt: at, detail: check.detail?.slice(0, 300) ?? null });

    const alerts: number[] = [];
    if (certificateEndsAt) {
      const left = certificateEndsAt.getTime() - at.getTime();
      if (left > 0 && left < CERTIFICATE_WARNING) {
        const text = alertText.certificate(current.name, certificateEndsAt, Math.ceil(left / DAY), `${webUrl}/sites/${siteId}`);
        alerts.push(...(await saveAlert(tx, { kind: 'certificate', siteId, onceKey: `cert:${siteId}:${certificateEndsAt.getTime()}`, text }, at)));
      }
    }
    const seen = { lastCheckedAt: at, ...(certificateEndsAt ? { certificateEndsAt } : {}) };
    if (check.outcome === 'unknown') {
      await tx.update(site).set(seen).where(eq(site.id, siteId));
      return alerts;
    }

    const rule = ruleFor(current.intervalMinutes);
    const { health, event } = applyCheck({ ...NEW_HEALTH, ...pickHealth(current) }, check.outcome !== 'down', at, rule);
    await tx.update(site).set({ ...seen, ...health }).where(eq(site.id, siteId));

    if (event?.type === 'opened') {
      const saw = describeFailure(check.failureType, check.statusCode, check.detail);
      const [row] = await tx
        .insert(incident)
        .values({
          siteId, openKey: `site:${siteId}`, startedAt: event.startedAt, openedAt: at, saw,
          failureType: check.failureType, statusCode: check.statusCode,
        })
        .$returningId();
      // A site checked once a day was tried three times in one check.
      const failures = rule.downAfter === 1 ? check.tries : health.failStreak;
      const text = alertText.down(current.name, saw, failures, event.startedAt, `${webUrl}/incidents/${row!.id}`);
      alerts.push(...(await saveAlert(tx, { kind: 'down', siteId, incidentId: row!.id, onceKey: `incident:${row!.id}:open`, text }, at)));
    }
    if (event?.type === 'closed') {
      const [open] = await tx.select().from(incident).where(eq(incident.openKey, `site:${siteId}`)).for('update');
      if (open) {
        await tx.update(incident).set({ openKey: null, endedAt: event.endedAt, closedAt: at }).where(eq(incident.id, open.id));
        const text = alertText.recovered(current.name, event.endedAt.getTime() - open.startedAt.getTime(), `${webUrl}/incidents/${open.id}`);
        alerts.push(...(await saveAlert(tx, { kind: 'recovered', siteId, incidentId: open.id, onceKey: `incident:${open.id}:close`, text }, at)));
      }
    }
    return alerts;
  });
}

const pickHealth = ({ failStreak, okStreak, streakSince, isDown }: Site) => ({ failStreak, okStreak, streakSince, isDown });

const CHECKER = 'checker';

export async function openCheckerProblem(db: Db, sites: number, at: Date, webUrl: string): Promise<number[]> {
  return inTransaction(db, async (tx) => {
    // The one setting row is the lock here: there is no site row to use.
    await tx.select().from(setting).where(eq(setting.id, 1)).for('update');
    const [open] = await tx.select({ id: incident.id }).from(incident).where(eq(incident.openKey, CHECKER));
    if (open) return [];
    const [row] = await tx
      .insert(incident)
      .values({ openKey: CHECKER, startedAt: at, openedAt: at, saw: `All ${sites} sites failed at once` })
      .$returningId();
    const text = alertText.checkerProblem(sites, at, `${webUrl}/incidents/${row!.id}`);
    return saveAlert(tx, { kind: 'checker_problem', incidentId: row!.id, onceKey: `incident:${row!.id}:open`, text }, at);
  });
}

export async function closeCheckerProblem(db: Db, at: Date, webUrl: string): Promise<number[]> {
  // Nearly always there is nothing to close, so look before starting a transaction.
  const [maybe] = await db.select({ id: incident.id }).from(incident).where(eq(incident.openKey, CHECKER));
  if (!maybe) return [];
  return inTransaction(db, async (tx) => {
    const [open] = await tx.select().from(incident).where(eq(incident.openKey, CHECKER)).for('update');
    if (!open) return [];
    await tx.update(incident).set({ openKey: null, endedAt: at, closedAt: at }).where(eq(incident.id, open.id));
    const text = alertText.checkerRecovered(at.getTime() - open.startedAt.getTime(), `${webUrl}/incidents/${open.id}`);
    return saveAlert(tx, { kind: 'checker_recovered', incidentId: open.id, onceKey: `incident:${open.id}:close`, text }, at);
  });
}

export async function markRunFinished(db: Db, at: Date): Promise<void> {
  await db.update(setting).set({ lastRunAt: at }).where(eq(setting.id, 1));
}
