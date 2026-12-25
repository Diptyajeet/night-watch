import { TELEGRAM_TRIES } from '@nw/core';
import type { Config } from '@nw/runtime';

type Channels = Pick<Config, 'telegramToken' | 'telegramChatId' | 'telegramApiUrl' | 'discordWebhookUrl'>;

/** Sends one message and returns the channel used. Text goes out as plain text, so an error's wording cannot add formatting or mentions. */
export async function sendText(config: Channels, text: string, triesSoFar: number): Promise<string> {
  const telegram = Boolean(config.telegramToken && config.telegramChatId);
  const discord = Boolean(config.discordWebhookUrl);
  if (!telegram && !discord) throw new Error('No alert channel is set up');
  if (telegram && !(discord && triesSoFar >= TELEGRAM_TRIES)) {
    await post('Telegram', `${config.telegramApiUrl}/bot${config.telegramToken}/sendMessage`, {
      chat_id: config.telegramChatId, text: text.slice(0, 4000), link_preview_options: { is_disabled: true },
    });
    return 'telegram';
  }
  await post('Discord', config.discordWebhookUrl, { content: text.slice(0, 1900), allowed_mentions: { parse: [] } });
  return 'discord';
}

async function post(name: string, url: string, body: unknown): Promise<void> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // The original error may contain the address, and with it the bot token.
    throw new Error(`${name} could not be reached`);
  }
  if (!response.ok) throw new Error(`${name} answered ${response.status}`);
}
