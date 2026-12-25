import { connect } from '@nw/db';
import { createQueue, loadConfig, log } from '@nw/runtime';
import { runChecks } from './run.ts';

// Kept between runs while the Lambda is warm.
const ready = loadConfig().then((config) => ({ config, queue: createQueue(config), db: connect(config.databaseUrl).db }));

export async function handler(): Promise<void> {
  log('run_finished', await runChecks(await ready));
}
