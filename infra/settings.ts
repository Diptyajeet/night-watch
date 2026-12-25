import { existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The names below are used by the deploy, settings and remove commands alike. */
export const STACK = 'NightWatch';
export const SSM_PATH = '/night-watch';

/** What goes to Parameter Store. `true` means the live service does not start without it. */
export const SECRETS: Record<string, boolean> = {
  DATABASE_URL: true,
  WEB_URL: true,
  OWNER_GITHUB_ID: true,
  GITHUB_CLIENT_ID: true,
  GITHUB_CLIENT_SECRET: true,
  TELEGRAM_BOT_TOKEN: true,
  TELEGRAM_CHAT_ID: true,
  DISCORD_WEBHOOK_URL: false,
  REPO_URL: false,
};

/** Reads the owner's own `.env.aws`, which git ignores. Returns when it was last changed. */
export function readSettingsFile(): string {
  const file = fileURLToPath(new URL('../.env.aws', import.meta.url));
  if (!existsSync(file)) return 'none';
  process.loadEnvFile(file);
  return statSync(file).mtime.toISOString();
}
