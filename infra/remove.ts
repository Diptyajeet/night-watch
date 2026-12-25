import { createInterface } from 'node:readline/promises';
import { CloudFormationClient } from '@aws-sdk/client-cloudformation';
import { S3Client } from '@aws-sdk/client-s3';
import { SSMClient } from '@aws-sdk/client-ssm';
import { removeAll } from './remove-all.ts';

const ask = createInterface({ input: process.stdin, output: process.stdout });
const answer = await ask.question('This removes Night Watch from AWS: Lambdas, queues, schedules, logs, budget and saved settings.\nThe database, Vercel and GitHub are not touched. Type "remove" to go on: ');
ask.close();
if (answer.trim() !== 'remove') {
  console.log('Nothing was removed.');
  process.exit(1);
}
await removeAll({ stacks: new CloudFormationClient({}), files: new S3Client({}), parameters: new SSMClient({}) }, console.log);
