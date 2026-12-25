import { Controller, Get, Module, Res } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { DAY, SITE_STATES, STALE_AFTER_MS } from '@nw/core';
import { dayHistory, listSites, recentChecks, schema } from '@nw/db';
import type { Response } from 'express';
import { z } from 'zod';
import { InjectDeps, Public, Returns, type Deps } from './core.ts';
import { LOOK_BACK, stateOf } from './sites.ts';

// Names, states and days only. Addresses, ids and error text are never part of it.
const statusView = z.object({
  updatedAt: z.date().nullable(),
  stale: z.boolean(),
  sites: z.array(z.object({ name: z.string(), state: z.enum(SITE_STATES), days: z.array(z.object({ day: z.string(), checks: z.number(), down: z.number(), asleep: z.number() })) })),
});
const heartbeat = z.object({ ok: z.boolean(), lastRunSecondsAgo: z.number().nullable() });

const KEEP_MS = 60_000;

@Controller()
export class StatusController {
  private kept: { at: number; view: Promise<z.output<typeof statusView>> } | undefined;
  constructor(@InjectDeps() private readonly deps: Deps) {}

  private async lastRunAt(): Promise<Date | null> {
    const [row] = await this.deps.db.select({ at: schema.setting.lastRunAt }).from(schema.setting);
    return row?.at ?? null;
  }

  /** Anyone may open this, so one answer is shared by everybody for a minute. */
  @Get('status')
  @Public()
  @Returns(statusView)
  async status() {
    const now = this.deps.now().getTime();
    if (!this.kept || now - this.kept.at > KEEP_MS) {
      const view = this.build();
      this.kept = { at: now, view };
      view.catch(() => (this.kept = undefined));
    }
    return this.kept.view;
  }

  private async build(): Promise<z.output<typeof statusView>> {
    const { db } = this.deps;
    const now = this.deps.now();
    const sites = (await listSites(db)).filter((s) => s.onStatusPage);
    const ids = sites.map((s) => s.id);
    const [history, recent, updatedAt] = await Promise.all([dayHistory(db, ids, now), recentChecks(db, ids, new Date(now.getTime() - LOOK_BACK)), this.lastRunAt()]);
    return {
      updatedAt,
      stale: !updatedAt || now.getTime() - updatedAt.getTime() > STALE_AFTER_MS,
      sites: sites.map((s) => ({ name: s.name, state: stateOf(s, recent.get(s.id)!, now), days: history.get(s.id)! })),
    };
  }

  /** For the GitHub job that watches the watcher. It answers 503 when no run of checks has finished lately. */
  @Get('heartbeat')
  @Public()
  @ApiOperation({ summary: 'Answers 503 when the checks have stopped.' })
  @Returns(heartbeat)
  async heartbeat(@Res({ passthrough: true }) response: Response) {
    const at = await this.lastRunAt();
    const age = at && Math.min(this.deps.now().getTime() - at.getTime(), 365 * DAY);
    const ok = age !== null && age <= STALE_AFTER_MS;
    if (!ok) response.status(503);
    return { ok, lastRunSecondsAgo: age === null ? null : Math.round(age / 1000) };
  }
}

@Module({ controllers: [StatusController] })
export class StatusModule {}
