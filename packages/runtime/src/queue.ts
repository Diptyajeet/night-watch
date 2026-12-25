import { GetQueueAttributesCommand, SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import type { QueueMessage } from '@nw/core';
import type { Config } from './config.ts';

export interface Queue {
  send(message: QueueMessage, delayMs?: number): Promise<void>;
  /** How many messages gave up and are waiting to be looked at. */
  deadCount(): Promise<number>;
}

export const sqsClient = (config: Pick<Config, 'sqsEndpoint'>) =>
  new SQSClient(
    config.sqsEndpoint
      ? { endpoint: config.sqsEndpoint, region: 'local', credentials: { accessKeyId: 'local', secretAccessKey: 'local' } }
      : {},
  );

export function createQueue(config: Pick<Config, 'sqsEndpoint' | 'queueUrl' | 'deadQueueUrl'>, client = sqsClient(config)): Queue {
  return {
    async send(message, delayMs = 0) {
      await client.send(
        new SendMessageCommand({
          QueueUrl: config.queueUrl,
          MessageBody: JSON.stringify(message),
          DelaySeconds: Math.min(900, Math.ceil(delayMs / 1000)),
        }),
      );
    },
    async deadCount() {
      const { Attributes } = await client.send(
        new GetQueueAttributesCommand({ QueueUrl: config.deadQueueUrl, AttributeNames: ['ApproximateNumberOfMessages'] }),
      );
      return Number(Attributes?.ApproximateNumberOfMessages ?? 0);
    },
  };
}

/**
 * Tells the worker about saved alerts. Failing here is fine: the alerts are in the database, and
 * the checker sends any that are waiting again on its next run.
 */
export async function announceAlerts(queue: Queue, alertIds: number[], delayMs = 0): Promise<void> {
  await Promise.allSettled(alertIds.map((alertId) => queue.send({ id: `alert-${alertId}`, kind: 'alert', alertId }, delayMs)));
}
