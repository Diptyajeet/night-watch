import { Body, Controller, Get, Module, NotFoundException, Param, Patch, Query } from '@nestjs/common';
import { dayOf, GROUP_STATES, type GroupState } from '@nw/core';
import { schema } from '@nw/db';
import { and, desc, eq, gt } from 'drizzle-orm';
import { z } from 'zod';
import { done, DONE, idSchema, InjectDeps, Returns, type Deps } from './core.ts';

const { errorGroup, errorEvent, intakeUsage, site } = schema;

const state = z.enum(GROUP_STATES);
const group = z.object({
  id: z.number(), siteId: z.number(), siteName: z.string(), type: z.string(), message: z.string(), state, cameBack: z.boolean(),
  count: z.number(), firstSeen: z.date(), lastSeen: z.date(),
});
const errorList = z.object({ groups: z.array(group), dropped: z.array(z.object({ siteName: z.string(), today: z.number() })) });
const errorView = z.object({
  group,
  examples: z.array(z.object({ id: z.number(), message: z.string(), stack: z.string(), url: z.string(), happenedAt: z.date() })),
});

const columns = {
  id: errorGroup.id, siteId: errorGroup.siteId, siteName: site.name, type: errorGroup.type, message: errorGroup.message, state: errorGroup.state,
  cameBack: errorGroup.cameBack, count: errorGroup.count, firstSeen: errorGroup.firstSeen, lastSeen: errorGroup.lastSeen,
};

@Controller('errors')
export class ErrorsController {
  constructor(@InjectDeps() private readonly deps: Deps) {}

  @Get()
  @Returns(errorList)
  async list(
    @Query('sort', { schema: z.enum(['recent', 'frequent']).default('recent') }) sort: 'recent' | 'frequent',
    @Query('state', { schema: state.default('open') }) wanted: GroupState,
    @Query('siteId', { schema: idSchema.optional() }) siteId?: number,
  ) {
    const { db } = this.deps;
    const [groups, dropped] = await Promise.all([
      db
        .select(columns)
        .from(errorGroup)
        .innerJoin(site, eq(site.id, errorGroup.siteId))
        .where(and(eq(errorGroup.state, wanted), siteId ? eq(errorGroup.siteId, siteId) : undefined))
        .orderBy(desc(sort === 'recent' ? errorGroup.lastSeen : errorGroup.count))
        .limit(100),
      db
        .select({ siteName: site.name, today: intakeUsage.dropped })
        .from(intakeUsage)
        .innerJoin(site, eq(site.id, intakeUsage.siteId))
        .where(and(eq(intakeUsage.period, `d:${dayOf(this.deps.now())}`), gt(intakeUsage.dropped, 0))),
    ]);
    return { groups, dropped };
  }

  @Get(':id')
  @Returns(errorView)
  async one(@Param('id', { schema: idSchema }) id: number) {
    const { db } = this.deps;
    const [found] = await db.select(columns).from(errorGroup).innerJoin(site, eq(site.id, errorGroup.siteId)).where(eq(errorGroup.id, id));
    if (!found) throw new NotFoundException('There is no such error');
    return { group: found, examples: await db.select().from(errorEvent).where(eq(errorEvent.groupId, id)).orderBy(desc(errorEvent.id)).limit(20) };
  }

  @Patch(':id')
  @Returns(done)
  async change(@Param('id', { schema: idSchema }) id: number, @Body({ schema: z.strictObject({ state }) }) body: { state: GroupState }) {
    const [result] = await this.deps.db
      .update(errorGroup)
      .set({ state: body.state, ...(body.state === 'resolved' ? { cameBack: false } : {}) })
      .where(eq(errorGroup.id, id));
    if (!result.affectedRows) throw new NotFoundException('There is no such error');
    return DONE;
  }
}

@Module({ controllers: [ErrorsController] })
export class ErrorsModule {}
