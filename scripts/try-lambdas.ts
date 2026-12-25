import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { CreateQueueCommand, DeleteQueueCommand, ReceiveMessageCommand } from '@aws-sdk/client-sqs';
import { addSite, connect, runMigrations } from '@nw/db';
import { sqsClient } from '@nw/runtime';
import mysql from 'mysql2/promise';

/**
 * Runs the three built Lambdas in AWS's own Lambda image, as production, with the local database and
 * queue behind them. A few lines stand in for Parameter Store. No AWS account is involved.
 */
const IMAGE = 'public.ecr.aws/lambda/nodejs:24';
const SERVER = 'mysql://root:local-only@127.0.0.1:3310';
const NAME = 'night_watch_lambdas';
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const compose = (service: string) => docker('compose', 'ps', '-q', service);

const admin = await mysql.createConnection(SERVER);
await admin.query(`DROP DATABASE IF EXISTS ${NAME}`);
await admin.query(`CREATE DATABASE ${NAME}`);
const { db, pool, close } = connect(`${SERVER}/${NAME}`);
await runMigrations(db);
await addSite(db, { name: 'Try', url: 'http://127.0.0.1:1/', intervalMinutes: 5 });
const count = async (sql: string) => Number(((await pool.query(sql))[0] as { n: number }[])[0]!.n);

const sqs = sqsClient({ sqsEndpoint: 'http://127.0.0.1:9324' });
// A run that stopped halfway may have left messages behind, so start with a new queue.
const queue = async () => (await sqs.send(new CreateQueueCommand({ QueueName: 'night-watch-lambdas' }))).QueueUrl;
await sqs.send(new DeleteQueueCommand({ QueueUrl: await queue() }));
const QueueUrl = await queue();

const secrets = {
  DATABASE_URL: `mysql://root:local-only@127.0.0.1:3306/${NAME}`, WEB_URL: 'https://dashboard.example', OWNER_GITHUB_ID: '1',
  GITHUB_CLIENT_ID: 'x', GITHUB_CLIENT_SECRET: 'x', TELEGRAM_BOT_TOKEN: 'x', TELEGRAM_CHAT_ID: 'x',
};
// Two pages, to prove that all of them are read.
const parameterStore = `const all = ${JSON.stringify(Object.entries(secrets).map(([k, Value]) => ({ Name: `/night-watch/${k}`, Value })))};
require('http').createServer((q, r) => { let b = ''; q.on('data', (d) => b += d).on('end', () => {
  const more = JSON.parse(b).NextToken; r.setHeader('content-type', 'application/x-amz-json-1.1');
  r.end(JSON.stringify(more ? { Parameters: all.slice(4) } : { Parameters: all.slice(0, 4), NextToken: 'more' })); }); }).listen(4999, '127.0.0.1')`;

function start(app: string, memory: number) {
  const env = {
    NODE_ENV: 'production', SSM_PATH: '/night-watch', QUEUE_URL: 'http://sqs:9324/000000000000/night-watch-lambdas', DEAD_QUEUE_URL: 'http://sqs:9324/000000000000/night-watch-dead',
    AWS_ENDPOINT_URL_SQS: 'http://sqs:9324', AWS_ENDPOINT_URL_SSM: 'http://127.0.0.1:4999',
    AWS_REGION: 'ap-south-1', AWS_ACCESS_KEY_ID: 'local', AWS_SECRET_ACCESS_KEY: 'local',
  };
  // Sharing MySQL's network makes the database "this machine", which is the only case that goes without TLS.
  const id = docker(
    'run', '-d', '--rm', `--network=container:${compose('mysql')}`, `--memory=${memory}m`, '--cpus=1',
    '-v', `${process.cwd()}/apps/${app}/dist:/var/task:ro`, ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]), IMAGE, 'lambda.handler',
  );
  docker('exec', '-d', id, '/var/lang/bin/node', '-e', parameterStore);
  return {
    async call<T>(event: unknown): Promise<T> {
      const url = 'http://127.0.0.1:8080/2015-03-31/functions/function/invocations';
      const answer = docker('exec', id, 'curl', '-sS', '--retry', '5', '--retry-connrefused', '--retry-delay', '1', url, '-d', JSON.stringify(event));
      const value = JSON.parse(answer || 'null') as T & { errorMessage?: string };
      if (value?.errorMessage) throw new Error(`${app}: ${value.errorMessage}\n${docker('logs', id)}`);
      return value;
    },
    logs: () => execFileSync('docker', ['logs', id], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
    stop: () => void docker('kill', id),
  };
}

type Answer = { statusCode: number; headers: Record<string, string>; body: string };
const request = (method: string, path: string, body = '', headers = {}) => ({
  version: '2.0', routeKey: '$default', rawPath: path, rawQueryString: '', headers: { host: 'api.example', ...headers }, isBase64Encoded: Boolean(body),
  // Function URLs hand over the body in base64 unless they know the type to be text.
  body: Buffer.from(body).toString('base64'), requestContext: { http: { method, path, protocol: 'HTTP/1.1', sourceIp: '203.0.113.9', userAgent: 'x' }, stage: '$default', domainName: 'api.example' },
});

const starts: number[] = [];
for (let i = 0; i < 5; i++) {
  const api = start('api', 512);
  try {
    const status = await api.call<Answer>(request('GET', '/status'));
    assert.equal(status.statusCode, 200, status.body);
    starts.push(Number(/Init Duration: ([\d.]+)/.exec(api.logs())?.[1] ?? NaN) + Number(/\tDuration: ([\d.]+)/.exec(api.logs())?.[1] ?? NaN));
    if (i) continue;
    assert.equal((await api.call<Answer>(request('GET', '/sites'))).statusCode, 401);
    assert.equal((await api.call<Answer>(request('GET', '/heartbeat'))).statusCode, 503, 'no run has finished yet');
    const report = JSON.stringify({ reports: [{ type: 'TypeError', message: 'Broken for a@b.example', stack: 'TypeError\n    at buy (http://127.0.0.1:1/shop.js:1:1)', url: 'http://127.0.0.1:1/?q=1', at: new Date().toISOString() }] });
    const [{ public_key }] = (await pool.query('SELECT public_key FROM site'))[0] as [{ public_key: string }];
    const sent = await api.call<Answer>(request('POST', `/intake/${public_key}`, report, { origin: 'http://127.0.0.1:1', 'content-type': 'text/plain' }));
    assert.equal(sent.statusCode, 200, sent.body);
    assert.equal((await api.call<Answer>(request('POST', `/intake/${public_key}`, report, { origin: 'https://other.example' }))).statusCode, 403);
  } finally {
    api.stop();
  }
}
console.log('api      status page, sign-in wall, heartbeat and intake answer as they should');

const worker = start('worker', 256);
try {
  const { Messages = [] } = await sqs.send(new ReceiveMessageCommand({ QueueUrl, WaitTimeSeconds: 2 }));
  assert.equal(Messages.length, 1);
  const Records = [{ messageId: 'good', body: Messages[0]!.Body }, { messageId: 'bad', body: '{"kind":"nonsense"}' }];
  for (let i = 0; i < 2; i++) assert.deepEqual(await worker.call({ Records }), { batchItemFailures: [{ itemIdentifier: 'bad' }] });
  assert.equal(await count('SELECT `count` n FROM error_group'), 1, 'the same message twice counts once');
  assert.equal(await count("SELECT count(*) n FROM error_event WHERE message LIKE '%a@b%' OR url LIKE '%?%'"), 0);
  await worker.call({ kind: 'daily' });
} finally {
  worker.stop();
}
console.log('worker   saved one error once, gave back only the bad message, and ran the daily job');

const checker = start('checker', 256);
try {
  await checker.call({});
  assert.equal(await count("SELECT count(*) n FROM check_result WHERE failure_type = 'connect'"), 1, 'a private address is refused');
  assert.equal(await count('SELECT count(*) n FROM setting WHERE last_run_at IS NOT NULL'), 1);
} finally {
  checker.stop();
}
console.log('checker  finished a run and refused a private address');

starts.sort((a, b) => a - b);
console.log(`API cold start, start-up plus first answer, 5 times: ${starts.map((ms) => Math.round(ms)).join(', ')} ms`);
await sqs.send(new DeleteQueueCommand({ QueueUrl }));
await close();
await admin.query(`DROP DATABASE ${NAME}`);
await admin.end();
