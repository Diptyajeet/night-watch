import serverlessExpress from '@codegenie/serverless-express';
import { connect } from '@nw/db';
import { createQueue, loadConfig } from '@nw/runtime';
import type { LambdaFunctionURLEvent, LambdaFunctionURLResult } from 'aws-lambda';
import { createApp } from './app.ts';

// Runs once, when AWS starts a new copy. Later requests reuse the result.
async function start() {
  const config = await loadConfig();
  const app = await createApp({ config, queue: createQueue(config), db: connect(config.databaseUrl).db, now: () => new Date() });
  await app.init();
  return serverlessExpress<LambdaFunctionURLEvent, LambdaFunctionURLResult>({ app: app.getHttpAdapter().getInstance() });
}
const ready = start();

export const handler = async (event: LambdaFunctionURLEvent, context: never): Promise<LambdaFunctionURLResult> =>
  (await ready)(event, context, () => undefined) as Promise<LambdaFunctionURLResult>;
