import 'reflect-metadata';
import { Module, StandardSchemaSerializerInterceptor, StandardSchemaValidationPipe, type DynamicModule } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import express from 'express';
import { AlertsModule } from './alerts.ts';
import { AuthModule } from './auth.ts';
import { ChecksModule } from './checks.ts';
import { DepsModule, ErrorFilter, invalidInput, type Deps } from './core.ts';
import { ErrorsModule } from './errors.ts';
import { IncidentsModule } from './incidents.ts';
import { IntakeModule, MAX_REPORT_SIZE } from './intake.ts';
import { SitesModule } from './sites.ts';
import { StatusModule } from './status.ts';

@Module({})
class AppModule {
  static with(deps: Deps): DynamicModule {
    return { module: AppModule, imports: [DepsModule.with(deps), AuthModule, SitesModule, ChecksModule, IncidentsModule, ErrorsModule, IntakeModule, AlertsModule, StatusModule] };
  }
}

export async function createApp(deps: Deps): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.with(deps), { bodyParser: false, logger: ['error', 'warn'], abortOnError: false });
  app.disable('x-powered-by');
  app.use((_: express.Request, response: express.Response, next: express.NextFunction) => {
    response.set({ 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'" });
    next();
  });
  // Reports arrive as plain text, whatever they claim to be, so that browsers need no permission request.
  app.use('/intake', express.text({ type: () => true, limit: MAX_REPORT_SIZE }));
  app.use(express.json({ limit: '32kb' }));
  app.useGlobalPipes(new StandardSchemaValidationPipe({ exceptionFactory: invalidInput }));
  app.useGlobalInterceptors(new StandardSchemaSerializerInterceptor(app.get(Reflector)));
  app.useGlobalFilters(new ErrorFilter());
  return app;
}

/** The API's own description, made from the code above. The dashboard's types come from it. */
export function describeApi(app: NestExpressApplication) {
  const info = new DocumentBuilder().setTitle('Night Watch').setDescription('Sites, checks, incidents, errors and alerts.').setVersion('1.0').build();
  return SwaggerModule.createDocument(app, info, { operationIdFactory: (controller, method) => `${controller.replace('Controller', '').toLowerCase()}_${method}` });
}
