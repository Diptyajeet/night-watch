import { randomUUID } from 'node:crypto';
import { Controller, ForbiddenException, HttpCode, HttpException, Module, Param, Post, Req, Res, ServiceUnavailableException } from '@nestjs/common';
import { ApiBody, ApiOperation } from '@nestjs/swagger';
import { cleanReport, dayOf } from '@nw/core';
import { addDropped, schema, useAllowance } from '@nw/db';
import { log, messageOf } from '@nw/runtime';
import { eq } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { done, DONE, InjectDeps, invalidInput, Public, Returns, type Deps } from './core.ts';

export const MAX_REPORT_SIZE = 32 * 1024;

const bodySchema = z.object({
  reports: z
    .array(z.object({ type: z.string().max(200), message: z.string().max(4000), stack: z.string().max(16_000), url: z.string().max(2000), at: z.string().max(40) }))
    .min(1)
    .max(20),
});

const KEY_LIFE_MS = 60_000;
const DROPPED_EVERY_MS = 10_000;
interface Owner { id: number; origin: string }

/**
 * The one door that strangers can knock on. The key is visible in every page, so nothing here is
 * trusted: each step is cheaper than the next, and a flood is stopped before it reaches the database.
 */
@Controller('intake')
export class IntakeController {
  private readonly keys = new Map<string, { owner: Owner | null; until: number }>();
  private readonly blocked = new Map<number, { until: number; dropped: number; savedAt: number }>();
  constructor(@InjectDeps() private readonly deps: Deps) {}

  @Post(':key')
  @Public()
  @HttpCode(200)
  @ApiOperation({ summary: 'Takes error reports from one site. Sent as plain text that holds JSON.' })
  @ApiBody({ schema: { type: 'object', required: ['reports'], properties: { reports: { type: 'array', maxItems: 20, items: { type: 'object' } } } } })
  @Returns(done)
  async take(@Param('key', { schema: z.string().regex(/^nw_[0-9a-f]{32}$/, 'This is not a site key') }) key: string, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const owner = await this.ownerOf(key);
    // One answer for both cases, so the intake cannot be used to test which keys exist.
    if (!owner || request.headers.origin !== owner.origin) throw new ForbiddenException('This key cannot be used from here');
    response.set({ 'access-control-allow-origin': owner.origin, vary: 'Origin' });

    const parsed = bodySchema.safeParse(readJson(request.body));
    if (!parsed.success) throw invalidInput(parsed.error.issues);
    const reports = parsed.data.reports.map(cleanReport);
    if (!(await this.mayUse(owner.id, reports.length))) throw new HttpException('Too many reports. They were counted and dropped.', 429);

    try {
      await this.deps.queue.send({ id: randomUUID(), kind: 'errors', siteId: owner.id, reports });
    } catch (error) {
      log('queue_unreachable', { error: messageOf(error) });
      throw new ServiceUnavailableException('The report could not be kept. Try again later.');
    }
    return DONE;
  }

  private async ownerOf(key: string): Promise<Owner | null> {
    const now = Date.now();
    const known = this.keys.get(key);
    if (known && known.until > now) return known.owner;
    const [site] = await this.deps.db.select({ id: schema.site.id, url: schema.site.url }).from(schema.site).where(eq(schema.site.publicKey, key));
    const owner = site ? { id: site.id, origin: new URL(site.url).origin } : null;
    if (this.keys.size > 1000) this.keys.clear(); // Someone is guessing. Do not let the guesses fill the memory.
    this.keys.set(key, { owner, until: now + KEY_LIFE_MS });
    return owner;
  }

  /** The totals are in the database, so the limit holds across every running copy of this API. */
  private async mayUse(siteId: number, reports: number): Promise<boolean> {
    const { db, config } = this.deps;
    const now = this.deps.now();
    const block = this.blocked.get(siteId);
    if (block && block.until > now.getTime()) {
      await this.drop(siteId, block, reports, now);
      return false;
    }
    const minute = `m:${now.toISOString().slice(0, 16)}`;
    const day = `d:${dayOf(now)}`;
    const overMinute = (await useAllowance(db, siteId, minute, reports)) > config.reportsPerMinute;
    const overDay = !overMinute && (await useAllowance(db, siteId, day, reports)) > config.reportsPerDay;
    if (!overMinute && !overDay) return true;
    // Remembered here, so the rest of a flood costs nothing. After a full day's worth, look again every five minutes.
    const until = overMinute ? (Math.floor(now.getTime() / 60_000) + 1) * 60_000 : now.getTime() + 300_000;
    const fresh = { until, dropped: block?.dropped ?? 0, savedAt: block?.savedAt ?? 0 };
    this.blocked.set(siteId, fresh);
    await this.drop(siteId, fresh, reports, now);
    return false;
  }

  private async drop(siteId: number, block: { dropped: number; savedAt: number }, reports: number, now: Date): Promise<void> {
    block.dropped += reports;
    if (now.getTime() - block.savedAt < DROPPED_EVERY_MS) return;
    const amount = block.dropped;
    block.dropped = 0;
    block.savedAt = now.getTime();
    await addDropped(this.deps.db, siteId, `d:${dayOf(now)}`, amount);
  }
}

function readJson(text: unknown): unknown {
  try {
    return JSON.parse(typeof text === 'string' ? text : '');
  } catch {
    return undefined;
  }
}

@Module({ controllers: [IntakeController] })
export class IntakeModule {}
