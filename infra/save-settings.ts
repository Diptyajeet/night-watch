import { PutParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import { readSettingsFile, SECRETS, SSM_PATH } from './settings.ts';

// Copies the settings in .env.aws to AWS Parameter Store, encrypted. Prints names, never values.
readSettingsFile();
const missing = Object.keys(SECRETS).filter((name) => SECRETS[name] && !process.env[name]);
if (missing.length) {
  console.error(`Fill these in in .env.aws first: ${missing.join(', ')}`);
  process.exit(1);
}
const client = new SSMClient({});
for (const name of Object.keys(SECRETS)) {
  const value = process.env[name];
  if (!value) continue;
  await client.send(new PutParameterCommand({ Name: `${SSM_PATH}/${name}`, Value: value, Type: 'SecureString', Tier: 'Standard', Overwrite: true }));
  console.log(`Saved ${name}`);
}
