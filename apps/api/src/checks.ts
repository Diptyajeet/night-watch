import { Controller, Get, Module, Param, Query } from '@nestjs/common';
import { speedOf, type SpeedRange } from '@nw/db';
import { z } from 'zod';
import { idSchema, InjectDeps, Returns, type Deps } from './core.ts';

const range = z.enum(['day', 'week', 'month']).default('day');

@Controller('sites/:id/speed')
export class ChecksController {
  constructor(@InjectDeps() private readonly deps: Deps) {}

  @Get()
  @Returns(z.array(z.object({ at: z.date(), averageMs: z.number().nullable(), slowestMs: z.number().nullable(), failed: z.number() })))
  async speed(@Param('id', { schema: idSchema }) id: number, @Query('range', { schema: range }) wanted: SpeedRange) {
    return speedOf(this.deps.db, id, wanted, this.deps.now());
  }
}

@Module({ controllers: [ChecksController] })
export class ChecksModule {}
