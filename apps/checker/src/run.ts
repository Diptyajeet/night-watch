import { setTimeout as sleep } from 'node:timers/promises';
import { isDaily, looksLikeCheckerProblem, ruleFor, slotOf } from '@nw/core';
import {
  claimSlot, closeCheckerProblem, dueAlerts, isPaused, listSites, markRunFinished, openCheckerProblem, recordCheck,
  type CheckOutcome, type Db, type Site,
} from '@nw/db';
import { announceAlerts, log, messageOf, type Config, type Queue } from '@nw/runtime';
import { openPage, type PageResult } from './open-page.ts';

/** How many sites are opened side by side. */
const AT_ONCE = 10;
/** A sleeping site that needs longer than this to answer was asleep. */
const AWAKE_MS = 10_000;

export interface RunDeps {
  db: Db;
  queue: Queue;
  config: Pick<Config, 'webUrl' | 'repoUrl' | 'allowPrivateHosts' | 'minuteMs'>;
  now?: () => Date;
  open?: typeof openPage;
}

interface Checked {
  site: Site;
  slot: Date;
  page: PageResult;
  tries: number;
}

/** One run: opens every site that is due, side by side, and saves each result as soon as it is known. */
export async function runChecks({ db, queue, config, now = () => new Date(), open = openPage }: RunDeps): Promise<{ checked: number }> {
  const started = now();
  const sites = (await listSites(db)).filter((s) => !isPaused(s, started));
  const slots = new Map(sites.map((s) => [s.id, slotOf(started, s.intervalMinutes * config.minuteMs)]));
  const wanted = sites.filter((s) => !s.claimedSlot || s.claimedSlot < slots.get(s.id)!);
  const claimed = await Promise.all(wanted.map((s) => claimSlot(db, s.id, slots.get(s.id)!)));
  const due = wanted.filter((_, i) => claimed[i]);

  // A run waits for nobody: each site gets its own turn, and daily sites, which may take minutes, do not use up the limit.
  const limit = limiter(AT_ONCE);
  const openSite = (site: Site) =>
    open(site.url, {
      timeoutMs: site.timeoutMs,
      requiredText: site.requiredText,
      allowPrivateHosts: config.allowPrivateHosts,
      userAgent: `NightWatch/1.0 (+${config.repoUrl})`,
    });
  const check = async (site: Site): Promise<Checked> => {
    const rule = ruleFor(site.intervalMinutes);
    const slot = slots.get(site.id)!;
    for (let tries = 1; ; tries++) {
      const page = await openSite(site);
      if (page.ok || tries > rule.retries) return { site, slot, page, tries };
      await sleep(rule.retryDelayMinutes * config.minuteMs);
    }
  };
  const checks = due.map((site) => (isDaily(site.intervalMinutes) ? check(site) : limit(() => check(site))));

  const isBroken = checkerJudge(
    checks.filter((_, i) => !isDaily(due[i]!.intervalMinutes)),
    async () => {
      // Sites that were not due act as witnesses. Otherwise an outage at one host, when only its
      // sites were due, would look like a problem of our own.
      const others = sites.filter((s) => !due.includes(s) && !isDaily(s.intervalMinutes));
      return Promise.all(others.map((s) => limit(async () => ({ good: (await openSite(s)).ok, alreadyDown: s.isDown }))));
    },
  );

  const results = await Promise.allSettled(
    checks.map(async (promise) => {
      const { site, slot, page, tries } = await promise;
      // A good answer is saved at once. A bad one waits until we know the checker itself is well.
      const problem = page.ok ? null : await isBroken();
      if (problem) await announceAlerts(queue, await openCheckerProblem(db, problem.sites, started, config.webUrl));
      const outcome: CheckOutcome['outcome'] = page.ok ? (site.sleeps && page.totalMs > AWAKE_MS ? 'asleep' : 'up') : problem ? 'unknown' : 'down';
      const { ok, ...facts } = page;
      await announceAlerts(queue, await recordCheck(db, site.id, slot, now(), { ...facts, outcome, tries }, config.webUrl));
      return ok;
    }),
  );
  for (const [i, r] of results.entries())
    if (r.status === 'rejected') log('check_not_saved', { site: due[i]!.id, error: messageOf(r.reason) });

  if (results.some((r) => r.status === 'fulfilled' && r.value))
    await announceAlerts(queue, await closeCheckerProblem(db, now(), config.webUrl));
  // Sends anything a crash or a lost message left behind.
  await announceAlerts(queue, await dueAlerts(db, now()));
  if (!results.length || results.some((r) => r.status === 'fulfilled')) await markRunFinished(db, now());
  return { checked: due.length };
}

/**
 * Returns a function that answers "did everything fail?". One good site settles it straight away,
 * so failures are normally saved without waiting for the slowest site.
 */
function checkerJudge(checks: Promise<Checked>[], askWitnesses: () => Promise<{ good: boolean; alreadyDown: boolean }[]>) {
  let answer: Promise<{ sites: number } | null> | undefined;
  return () =>
    (answer ??= (async () => {
      const oneGood = checks.map((c) => c.then(({ page }) => (page.ok ? true : Promise.reject(new Error('failed')))));
      if (await Promise.any(oneGood).catch(() => false)) return null;
      const failed = (await Promise.all(checks)).map(({ site }) => ({ good: false, alreadyDown: site.isDown }));
      const all = [...failed, ...(await askWitnesses())];
      return looksLikeCheckerProblem(all) ? { sites: all.length } : null;
    })());
}

function limiter(max: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (running >= max) await new Promise<void>((go) => waiting.push(go));
    else running++;
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}
