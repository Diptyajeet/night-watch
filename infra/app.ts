import { fileURLToPath } from 'node:url';
import { App } from 'aws-cdk-lib';
import { readSettingsFile, STACK } from './settings.ts';
import { NightWatchStack } from './stack.ts';

const settingsVersion = readSettingsFile();
const app = new App();
const alertEmail = (app.node.tryGetContext('alertEmail') as string | undefined) || process.env.ALERT_EMAIL;
if (!alertEmail) throw new Error('Set ALERT_EMAIL in .env.aws first. AWS writes to it when the bill reaches 1 US dollar.');

new NightWatchStack(app, STACK, {
  description: 'Night Watch: checks sites and sends alerts',
  apps: fileURLToPath(new URL('../apps', import.meta.url)),
  alertEmail,
  limitCopies: app.node.tryGetContext('limitCopies') === 'true' || process.env.LIMIT_COPIES === '1',
  settingsVersion,
});
