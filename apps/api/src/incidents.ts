import { Controller, Get, Module, NotFoundException, Param } from '@nestjs/common';
import { OUTCOMES } from '@nw/core';
import { checksAround, incidentsQuery, listSites, schema } from '@nw/db';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { idSchema, InjectDeps, Returns, type Deps } from './core.ts';
import { failureType, incidentBrief } from './shapes.ts';

const incidentView = z.object({
  incident: incidentBrief.extend({ openedAt: z.date(), closedAt: z.date().nullable() }),
  checks: z.array(
    z.object({
      at: z.date(), outcome: z.enum(OUTCOMES), statusCode: z.number().nullable(), totalMs: z.number(), firstByteMs: z.number().nullable(),
      failureType, detail: z.string().nullable(), tries: z.number(),
    }),
  ),
  alerts: z.array(z.object({ id: z.number(), kind: z.string(), status: z.enum(schema.ALERT_STATUSES), channel: z.string().nullable(), sentAt: z.date().nullable(), lastError: z.string().nullable(), createdAt: z.date() })),
});

@Controller('incidents')
export class IncidentsController {
  constructor(@InjectDeps() private readonly deps: Deps) {}

  @Get()
  @Returns(z.array(incidentBrief))
  async list() {
    const names = new Map((await listSites(this.deps.db)).map((s) => [s.id, s.name]));
    return (await incidentsQuery(this.deps.db, null)).map((i) => ({ ...i, siteName: names.get(i.siteId!) ?? null }));
  }

  @Get(':id')
  @Returns(incidentView)
  async one(@Param('id', { schema: idSchema }) id: number) {
    const { db } = this.deps;
    const [row] = await db
      .select({ incident: schema.incident, siteName: schema.site.name })
      .from(schema.incident)
      .leftJoin(schema.site, eq(schema.site.id, schema.incident.siteId))
      .where(eq(schema.incident.id, id));
    if (!row) throw new NotFoundException('There is no such incident');
    const { incident } = row;
    const [checks, alerts] = await Promise.all([
      incident.siteId ? checksAround(db, incident.siteId, incident.startedAt, incident.closedAt ?? this.deps.now()) : [],
      db.select().from(schema.alert).where(eq(schema.alert.incidentId, id)).orderBy(asc(schema.alert.id)),
    ]);
    return { incident: { ...incident, siteName: row.siteName }, checks: checks.map((c) => ({ ...c, at: c.checkedAt })), alerts };
  }
}

@Module({ controllers: [IncidentsController] })
export class IncidentsModule {}
