import { randomUUID } from 'node:crypto';
import { Body, Controller, Get, Module, Post, Put } from '@nestjs/common';
import { ALERT_KINDS, alertText } from '@nw/core';
import { saveAlert, schema } from '@nw/db';
import { announceAlerts } from '@nw/runtime';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { InjectDeps, Returns, done, DONE, type Deps } from './core.ts';

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time such as 23:00').nullable();
const quietHours = z
  .strictObject({ quietFrom: clock, quietTo: clock, letDownThrough: z.boolean() })
  .refine((q) => (q.quietFrom === null) === (q.quietTo === null), { message: 'Give both times, or neither', path: ['quietTo'] });

const alertView = z.object({
  id: z.number(), kind: z.enum(ALERT_KINDS), text: z.string(), status: z.enum(schema.ALERT_STATUSES), channel: z.string().nullable(),
  lastError: z.string().nullable(), createdAt: z.date(), sentAt: z.date().nullable(),
});

@Controller()
export class AlertsController {
  constructor(@InjectDeps() private readonly deps: Deps) {}

  @Get('settings')
  @Returns(z.object({ quietFrom: clock, quietTo: clock, letDownThrough: z.boolean(), apiUrl: z.string(), webUrl: z.string() }))
  async settings() {
    const [row] = await this.deps.db.select().from(schema.setting);
    const { apiUrl, webUrl } = this.deps.config;
    return { quietFrom: row?.quietFrom ?? null, quietTo: row?.quietTo ?? null, letDownThrough: row?.letDownThrough ?? true, apiUrl, webUrl };
  }

  @Put('settings')
  @Returns(done)
  async change(@Body({ schema: quietHours }) body: z.output<typeof quietHours>) {
    await this.deps.db.update(schema.setting).set(body).where(eq(schema.setting.id, 1));
    return DONE;
  }

  /** The latest messages and what became of them. */
  @Get('alerts')
  @Returns(z.array(alertView))
  async list() {
    return this.deps.db.select().from(schema.alert).orderBy(desc(schema.alert.id)).limit(15);
  }

  @Post('alerts/test')
  @Returns(z.object({ id: z.number() }))
  async test() {
    const { db, queue, config } = this.deps;
    const [id] = await saveAlert(db, { kind: 'test', onceKey: `test:${randomUUID()}`, text: alertText.test(config.webUrl) }, this.deps.now());
    await announceAlerts(queue, [id!]);
    return { id: id! };
  }
}

@Module({ controllers: [AlertsController] })
export class AlertsModule {}
