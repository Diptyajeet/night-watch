import type { SQSBatchResponse, SQSEvent } from 'aws-lambda';
import { connect, runDailyJob } from '@nw/db';
import { createQueue, loadConfig, log, messageOf } from '@nw/runtime';
import { handleMessage } from './handle.ts';

const ready = loadConfig().then((config) => ({ config, queue: createQueue(config), db: connect(config.databaseUrl).db }));

/** Started by the queue, or once a day by the scheduler with `{ "kind": "daily" }`. */
export async function handler(event: SQSEvent | { kind: 'daily' }): Promise<SQSBatchResponse | void> {
  const deps = await ready;
  if ('kind' in event) return log('daily_job_finished', await runDailyJob(deps.db, new Date()));
  const results = await Promise.allSettled(event.Records.map((r) => handleMessage(deps, r.body)));
  // Only the messages that failed go back to the queue.
  const batchItemFailures = results.flatMap((r, i) => {
    if (r.status === 'fulfilled') return [];
    log('message_failed', { error: messageOf(r.reason) });
    return [{ itemIdentifier: event.Records[i]!.messageId }];
  });
  return { batchItemFailures };
}
