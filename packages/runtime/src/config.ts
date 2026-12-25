import { GetParametersByPathCommand, SSMClient } from '@aws-sdk/client-ssm';

export interface Config {
  production: boolean;
  databaseUrl: string;
  queueUrl: string;
  deadQueueUrl: string;
  /** Only set locally, to reach the SQS stand-in. */
  sqsEndpoint?: string;
  /** Where the dashboard lives. Used for links, sign-in and the origin check. */
  webUrl: string;
  /** Where the API lives, as other sites reach it. */
  apiUrl: string;
  repoUrl: string;
  ownerGithubId: string;
  githubClientId: string;
  githubClientSecret: string;
  telegramToken: string;
  telegramChatId: string;
  telegramApiUrl: string;
  discordWebhookUrl: string;
  devLogin: boolean;
  /** `host:port` pairs the checker may open although they are private. For the naughty site only. */
  allowPrivateHosts: string[];
  /** Error reports one site may send. More are counted and dropped. */
  reportsPerMinute: number;
  reportsPerDay: number;
  /** How long one "minute" lasts, in milliseconds. Tests shorten it. */
  minuteMs: number;
}

type Env = Record<string, string | undefined>;

const LOCAL: Env = {
  DATABASE_URL: 'mysql://root:local-only@127.0.0.1:3310/night_watch',
  QUEUE_URL: 'http://127.0.0.1:9324/000000000000/night-watch',
  DEAD_QUEUE_URL: 'http://127.0.0.1:9324/000000000000/night-watch-dead',
  SQS_ENDPOINT: 'http://127.0.0.1:9324',
  WEB_URL: 'http://localhost:3100',
  API_URL: 'http://localhost:4100',
  TELEGRAM_BOT_TOKEN: 'local',
  TELEGRAM_CHAT_ID: 'owner',
  TELEGRAM_API_URL: 'http://127.0.0.1:4600/telegram',
  DEV_LOGIN: '1',
  ALLOW_PRIVATE_HOSTS: 'localhost:4600,127.0.0.1:4600',
};

const DEV_ONLY = ['DEV_LOGIN', 'ALLOW_PRIVATE_HOSTS', 'MINUTE_MS', 'SQS_ENDPOINT'];

/** Turns environment variables into settings. Refuses to start if a development shortcut is on in production. */
export function readConfig(env: Env): Config {
  // Lambda counts as production even if NODE_ENV was forgotten.
  const production = env.NODE_ENV === 'production' || Boolean(env.AWS_LAMBDA_FUNCTION_NAME);
  if (production) {
    const on = DEV_ONLY.filter((name) => env[name]);
    if (on.length) throw new Error(`Refusing to start: ${on.join(', ')} must not be set in production`);
  }
  const all = production ? env : { ...LOCAL, ...env };
  const need = (name: string) => {
    const value = all[name];
    if (!value) throw new Error(`Missing setting: ${name}`);
    return value;
  };
  return {
    production,
    databaseUrl: need('DATABASE_URL'),
    queueUrl: need('QUEUE_URL'),
    deadQueueUrl: need('DEAD_QUEUE_URL'),
    ...(all.SQS_ENDPOINT ? { sqsEndpoint: all.SQS_ENDPOINT } : {}),
    webUrl: need('WEB_URL').replace(/\/$/, ''),
    apiUrl: (all.API_URL ?? '').replace(/\/$/, ''),
    repoUrl: all.REPO_URL ?? 'https://github.com/diptyajeet/night-watch',
    ownerGithubId: all.OWNER_GITHUB_ID ?? '',
    githubClientId: all.GITHUB_CLIENT_ID ?? '',
    githubClientSecret: all.GITHUB_CLIENT_SECRET ?? '',
    telegramToken: all.TELEGRAM_BOT_TOKEN ?? '',
    telegramChatId: all.TELEGRAM_CHAT_ID ?? '',
    telegramApiUrl: all.TELEGRAM_API_URL ?? 'https://api.telegram.org',
    discordWebhookUrl: all.DISCORD_WEBHOOK_URL ?? '',
    devLogin: all.DEV_LOGIN === '1',
    allowPrivateHosts: (all.ALLOW_PRIVATE_HOSTS ?? '').split(',').filter(Boolean),
    reportsPerMinute: Number(all.REPORTS_PER_MINUTE ?? 120),
    reportsPerDay: Number(all.REPORTS_PER_DAY ?? 2000),
    minuteMs: Number(all.MINUTE_MS ?? 60_000),
  };
}

/** On AWS, secrets come from Parameter Store, which is free, rather than from plain environment variables. */
export async function loadConfig(env: Env = process.env): Promise<Config> {
  const path = env.SSM_PATH;
  if (!path) return readConfig(env);
  const secrets: Env = {};
  const client = new SSMClient({});
  let NextToken: string | undefined;
  do {
    const page = await client.send(new GetParametersByPathCommand({ Path: path, WithDecryption: true, NextToken }));
    for (const p of page.Parameters ?? []) secrets[p.Name!.slice(p.Name!.lastIndexOf('/') + 1)] = p.Value;
    NextToken = page.NextToken;
  } while (NextToken);
  return readConfig({ ...env, ...secrets });
}
