import { Body, Controller, Delete, Get, Module, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { DAY, HOUR, headline, siteState, SITE_STATES, uptimeOf, whyNotCheckable, type SiteState } from '@nw/core';
import { addSite, dayHistory, incidentsQuery, isPaused, listSites, newPublicKey, recentChecks, removeSite, schema, type Site } from '@nw/db';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { DONE, done, idSchema, InjectDeps, InvalidInput, Returns, type Deps } from './core.ts';
import { incidentBrief } from './shapes.ts';

const siteFields = z.strictObject({
  name: z.string().trim().min(1, 'Give the site a name').max(80),
  url: z.string().trim().max(500),
  intervalMinutes: z.union([z.literal(5), z.literal(15), z.literal(60), z.literal(1440)]),
  timeoutMs: z.number().int().min(1000).max(120_000),
  slowMs: z.number().int().min(50).max(120_000),
  requiredText: z.string().trim().max(200).nullable().transform((text) => text || null),
  sleeps: z.boolean(),
  onStatusPage: z.boolean(),
});
const newSite = siteFields.partial().required({ name: true, url: true });
const siteChanges = siteFields.partial();

export const siteSettings = z.object({
  id: z.number(), name: z.string(), url: z.string(), intervalMinutes: z.number(), timeoutMs: z.number(), slowMs: z.number(),
  requiredText: z.string().nullable(), sleeps: z.boolean(), onStatusPage: z.boolean(), publicKey: z.string(),
  pausedUntil: z.date().nullable(), lastCheckedAt: z.date().nullable(), certificateEndsAt: z.date().nullable(),
});
const stateSchema = z.enum(SITE_STATES);
const uptime = z.number().nullable();

const nowView = z.object({
  headline: z.object({ text: z.string(), tone: z.enum(['good', 'bad', 'unsure']) }),
  lastRunAt: z.date().nullable(),
  deadMessages: z.number().nullable(),
  sites: z.array(
    z.object({
      id: z.number(), name: z.string(), url: z.string(), intervalMinutes: z.number(), state: stateSchema, uptimeDay: uptime,
      lastCheckedAt: z.date().nullable(), incidentId: z.number().nullable(),
      /** Oldest first. */
      checks: z.array(z.object({ at: z.date(), outcome: z.enum(['up', 'asleep', 'down', 'unknown']), totalMs: z.number() })),
    }),
  ),
  incidents: z.array(incidentBrief),
});

const siteView = z.object({
  site: siteSettings,
  state: stateSchema,
  uptime: z.object({ days7: uptime, days30: uptime, days90: uptime }),
  days: z.array(z.object({ day: z.string(), checks: z.number(), down: z.number(), asleep: z.number(), medianMs: z.number().nullable() })),
  incidents: z.array(incidentBrief),
});

export const stateOf = (site: Site, recent: { outcome: 'up' | 'asleep' | 'down' | 'unknown'; totalMs: number }[], now: Date): SiteState =>
  siteState({ paused: isPaused(site, now), isDown: site.isDown, failStreak: site.failStreak, slowMs: site.slowMs, recent });

/** Far enough back to include the latest check of a site that is checked once a day. */
export const LOOK_BACK = 2 * DAY;

const settingsOf = (site: Site): z.infer<typeof siteSettings> => siteSettings.parse(site);

@Controller()
export class SitesController {
  private dead: { at: number; count: number | null } = { at: 0, count: null };
  constructor(@InjectDeps() private readonly deps: Deps) {}

  /** The queue service charges by the request, so the answer is kept for five minutes. */
  private async deadMessages(): Promise<number | null> {
    if (Date.now() - this.dead.at > 300_000) this.dead = { at: Date.now(), count: await this.deps.queue.deadCount().catch(() => null) };
    return this.dead.count;
  }

  @Get('now')
  @Returns(nowView)
  async now() {
    const { db } = this.deps;
    const now = this.deps.now();
    const sites = await listSites(db);
    const names = new Map(sites.map((s) => [s.id, s.name]));
    const [checks, [settings], incidents, deadMessages] = await Promise.all([
      recentChecks(db, sites.map((s) => s.id), new Date(now.getTime() - LOOK_BACK)),
      db.select().from(schema.setting),
      incidentsQuery(db, null, 5),
      this.deadMessages(),
    ]);
    const open = await db.select().from(schema.incident).where(eq(schema.incident.openKey, 'checker'));
    const openBySite = new Map(incidents.filter((i) => i.openKey && i.siteId).map((i) => [i.siteId, i.id]));
    const dayAgo = new Date(now.getTime() - DAY);
    const rows = sites.map((s) => {
      const recent = checks.get(s.id)!;
      const day = recent.filter((c) => c.at >= dayAgo);
      const known = day.filter((c) => c.outcome !== 'unknown');
      return {
        id: s.id, name: s.name, url: s.url, intervalMinutes: s.intervalMinutes, lastCheckedAt: s.lastCheckedAt,
        state: stateOf(s, recent, now),
        uptimeDay: uptimeOf([{ checks: known.length, down: known.filter((c) => c.outcome === 'down').length }]),
        incidentId: openBySite.get(s.id) ?? null,
        checks: day.reverse(),
      };
    });
    const lastRunAt = settings?.lastRunAt ?? null;
    return {
      headline: headline(rows, open.length > 0, lastRunAt && now.getTime() - lastRunAt.getTime()),
      lastRunAt, deadMessages, sites: rows,
      incidents: incidents.map((i) => ({ ...i, siteName: names.get(i.siteId!) ?? null })),
    };
  }

  @Get('sites')
  @Returns(z.array(siteSettings))
  async list() {
    return (await listSites(this.deps.db)).map(settingsOf);
  }

  @Post('sites')
  @Returns(z.object({ id: z.number() }))
  async add(@Body({ schema: newSite }) body: z.output<typeof newSite>) {
    this.mayAdd(body.url);
    return { id: await addSite(this.deps.db, body, this.deps.now()) };
  }

  /** Refuses what the checker would refuse. Only in development is one local address let through. */
  private mayAdd(address: string): void {
    const problem = whyNotCheckable(address);
    if (problem && !(URL.canParse(address) && this.deps.config.allowPrivateHosts.includes(new URL(address).host))) throw new InvalidInput({ url: problem });
  }

  private async find(id: number): Promise<Site> {
    const [found] = await this.deps.db.select().from(schema.site).where(eq(schema.site.id, id));
    if (!found) throw new NotFoundException('There is no such site');
    return found;
  }

  @Get('sites/:id')
  @Returns(siteView)
  async one(@Param('id', { schema: idSchema }) id: number) {
    const { db } = this.deps;
    const now = this.deps.now();
    const site = await this.find(id);
    const [history, recent, incidents] = await Promise.all([
      dayHistory(db, [id], now),
      recentChecks(db, [id], new Date(now.getTime() - LOOK_BACK)),
      incidentsQuery(db, id, 20),
    ]);
    const days = history.get(id)!;
    const last = (n: number) => uptimeOf(days.filter((d) => Date.parse(`${d.day}T18:30:00Z`) > now.getTime() - n * DAY));
    return {
      site: settingsOf(site),
      state: stateOf(site, recent.get(id)!, now),
      uptime: { days7: last(7), days30: last(30), days90: last(90) },
      days: days.map(({ day, checks, down, asleep, medianMs }) => ({ day, checks, down, asleep, medianMs })),
      incidents: incidents.map((i) => ({ ...i, siteName: site.name })),
    };
  }

  @Patch('sites/:id')
  @Returns(done)
  async change(@Param('id', { schema: idSchema }) id: number, @Body({ schema: siteChanges }) body: z.output<typeof siteChanges>) {
    const site = await this.find(id);
    if (body.url) this.mayAdd(body.url);
    // A new timetable makes the old slot meaningless, so the site is checked on the next run.
    const restart = body.intervalMinutes && body.intervalMinutes !== site.intervalMinutes ? { claimedSlot: null } : {};
    if (Object.keys(body).length) await this.deps.db.update(schema.site).set({ ...body, ...restart }).where(eq(schema.site.id, id));
    return DONE;
  }

  @Post('sites/:id/pause')
  @Returns(done)
  async pause(
    @Param('id', { schema: idSchema }) id: number,
    @Body({ schema: z.strictObject({ hours: z.number().min(0).max(87_600) }) }) { hours }: { hours: number },
  ) {
    await this.find(id);
    const pausedUntil = hours ? new Date(this.deps.now().getTime() + hours * HOUR) : null;
    await this.deps.db.update(schema.site).set({ pausedUntil }).where(eq(schema.site.id, id));
    return DONE;
  }

  @Post('sites/:id/key')
  @Returns(z.object({ publicKey: z.string() }))
  async replaceKey(@Param('id', { schema: idSchema }) id: number) {
    await this.find(id);
    const publicKey = newPublicKey();
    await this.deps.db.update(schema.site).set({ publicKey }).where(eq(schema.site.id, id));
    return { publicKey };
  }

  @Delete('sites/:id')
  @Returns(done)
  async remove(@Param('id', { schema: idSchema }) id: number) {
    await this.find(id);
    await removeSite(this.deps.db, id);
    return DONE;
  }
}

@Module({ controllers: [SitesController] })
export class SitesModule {}
