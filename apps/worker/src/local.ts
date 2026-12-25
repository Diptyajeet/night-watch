import { DeleteMessageCommand, ReceiveMessageCommand } from '@aws-sdk/client-sqs';
import { connect, runDailyJob } from '@nw/db';
import { createQueue, log, messageOf, readConfig, sqsClient } from '@nw/runtime';
import { handleMessage } from './handle.ts';

// Does what Lambda does on AWS: asks the queue for messages, and deletes each one once it is handled.
const config = readConfig(process.env);
const { db } = connect(config.databaseUrl);
const client = sqsClient(config);
const deps = { db, config, queue: createQueue(config, client) };

const daily = () => runDailyJob(db, new Date()).catch((error: unknown) => log('daily_job_failed', { error: messageOf(error) }));
void daily();
setInterval(daily, 3_600_000);

log('worker_ready');
for (;;) {
  try {
    const { Messages = [] } = await client.send(new ReceiveMessageCommand({ QueueUrl: config.queueUrl, MaxNumberOfMessages: 10, WaitTimeSeconds: 5 }));
    await Promise.all(
      Messages.map(async (m) => {
        try {
          await handleMessage(deps, m.Body ?? '');
          await client.send(new DeleteMessageCommand({ QueueUrl: config.queueUrl, ReceiptHandle: m.ReceiptHandle }));
        } catch (error) {
          log('message_failed', { error: messageOf(error) });
        }
      }),
    );
  } catch (error) {
    log('queue_unreachable', { error: messageOf(error) });
    await new Promise((r) => setTimeout(r, 2000));
  }
}
