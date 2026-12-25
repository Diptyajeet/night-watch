import { CreateQueueCommand, DeleteQueueCommand, GetQueueAttributesCommand, ReceiveMessageCommand } from '@aws-sdk/client-sqs';
import { createQueue, readConfig, sqsClient } from '@nw/runtime';
import { expect, it } from 'vitest';

it('moves a message that keeps failing to the dead-letter queue, where it is counted', async () => {
  const config = readConfig({});
  const client = sqsClient(config);
  const name = `test-${Date.now()}`;
  const make = async (QueueName: string, Attributes = {}) => (await client.send(new CreateQueueCommand({ QueueName, Attributes }))).QueueUrl!;
  const dead = await make(`${name}-dead`);
  const { Attributes } = await client.send(new GetQueueAttributesCommand({ QueueUrl: dead, AttributeNames: ['QueueArn'] }));
  const url = await make(name, { VisibilityTimeout: '0', RedrivePolicy: JSON.stringify({ deadLetterTargetArn: Attributes!.QueueArn, maxReceiveCount: 5 }) });
  const queue = createQueue({ ...config, queueUrl: url, deadQueueUrl: dead }, client);

  await queue.send({ id: 'x', kind: 'alert', alertId: 1 });
  let received = 0;
  for (let i = 0; i < 10; i++) received += (await client.send(new ReceiveMessageCommand({ QueueUrl: url }))).Messages?.length ?? 0;
  expect(received).toBe(5); // Never deleted, so the queue gives up after five.
  expect(await queue.deadCount()).toBe(1);
  for (const QueueUrl of [url, dead]) await client.send(new DeleteQueueCommand({ QueueUrl }));
});
