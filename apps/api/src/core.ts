import {
  applyDecorators, Global, HttpException, HttpStatus, Inject, Module, SerializeOptions, SetMetadata,
  type ArgumentsHost, type DynamicModule, type ExceptionFilter,
} from '@nestjs/common';
import { ApiOkResponse } from '@nestjs/swagger';
import type { Db } from '@nw/db';
import { log, messageOf, type Config, type Queue } from '@nw/runtime';
import type { Request, Response } from 'express';
import { z } from 'zod';

export interface Deps {
  db: Db;
  queue: Queue;
  config: Config;
  now: () => Date;
}

const DEPS = Symbol('deps');
/**
 * Everything a controller needs from outside. It is always injected by name, because the tools that
 * run and bundle this code (esbuild) do not produce the type information Nest would otherwise guess from.
 */
export const InjectDeps = () => Inject(DEPS);

@Global()
@Module({})
export class DepsModule {
  static with(deps: Deps): DynamicModule {
    return { module: DepsModule, providers: [{ provide: DEPS, useValue: deps }], exports: [DEPS] };
  }
}

/** Marks a route that works without signing in. */
export const PUBLIC = 'public';
export const Public = () => SetMetadata(PUBLIC, true);

/**
 * Documents a route's answer, and makes the compiler check that the method really returns it.
 * Fields the schema does not name are left out of the answer. Dates are written as text in JSON, which is how the dashboard sees them.
 */
export function Returns<S extends z.ZodType>(schema: S) {
  const json = z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    unrepresentable: 'any',
    override: ({ zodSchema, jsonSchema }) => {
      if (zodSchema._zod.def.type === 'date') Object.assign(jsonSchema, { type: 'string', format: 'date-time' });
    },
  }) as Record<string, unknown>;
  delete json.$schema;
  // Nest checks a list one item at a time.
  const each = schema instanceof z.ZodArray ? (schema.element as z.ZodType) : schema;
  return <T extends (...args: never[]) => Promise<z.output<S>>>(target: object, key: string, descriptor: TypedPropertyDescriptor<T>): void => {
    applyDecorators(ApiOkResponse({ schema: json }), SerializeOptions({ schema: each }))(target, key, descriptor as TypedPropertyDescriptor<unknown>);
  };
}

export const idSchema = z.coerce.number().int().positive();
export const done = z.object({ ok: z.literal(true) });
export const DONE = { ok: true } as const;

/** Every failure leaves the API as `{ error: { code, message, fields? } }`, and says nothing about the inside. */
export class ErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const status = statusOf(error);
    if (status >= 500) log('request_failed', { method: http.getRequest<Request>().method, path: http.getRequest<Request>().path, error: messageOf(error) });
    const fields = error instanceof InvalidInput ? error.fields : undefined;
    const message = error instanceof HttpException ? error.message : status < 500 ? 'The request could not be read' : 'Something went wrong';
    response.status(status).json({ error: { code: HttpStatus[status]?.toLowerCase() ?? 'error', message, ...(fields ? { fields } : {}) } });
  }
}

function statusOf(error: unknown): number {
  if (error instanceof HttpException) return error.getStatus();
  // Express's body readers put 413 and 400 on their own errors.
  if (error instanceof Error && 'status' in error && typeof error.status === 'number' && error.status < 500) return error.status;
  return 500;
}

export class InvalidInput extends HttpException {
  readonly fields: Record<string, string>;
  constructor(fields: Record<string, string>) {
    super(Object.values(fields)[0] ?? 'Check the values', 400);
    this.fields = fields;
  }
}

export const invalidInput = (issues: readonly { message: string; path?: readonly unknown[] | undefined }[]) =>
  new InvalidInput(
    Object.fromEntries(issues.map((i) => [(i.path ?? []).map((p) => (typeof p === 'object' && p ? (p as { key: unknown }).key : p)).join('.') || 'value', i.message])),
  );
