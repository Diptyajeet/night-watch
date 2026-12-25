import type { QueueMessage } from '@nw/core';
import { claimAlert, markFailed, markSent, saveReports, type Db } from '@nw/db';
import { announceAlerts, log, messageOf, type Config, type Queue } from '@nw/runtime';
import { sendText } from './send.ts';

export interface WorkerDeps {
  db: Db;
  queue: Queue;
  config: Pick<Config, 'webUrl' | 'telegramToken' | 'telegramChatId' | 'telegramApiUrl' | 'discordWebhookUrl'>;
  now?: () => Date;
  send?: typeof sendText;
}

/** Handles one queue message. Safe to call any number of times with the same message. Throwing sends it back to the queue. */
export async function handleMessage(deps: WorkerDeps, body: string): Promise<void> {
  const message = JSON.parse(body) as QueueMessage;
  const now = deps.now?.() ?? new Date();
  switch (message.kind) {
    case 'alert':
      return sendAlert(deps, message.alertId);
    case 'errors':
      return announceAlerts(deps.queue, await saveReports(deps.db, message.id, message.siteId, message.reports, now, deps.config.webUrl));
    default:
      throw new Error('Unknown kind of message');
  }
}

async function sendAlert({ db, queue, config, now = () => new Date(), send = sendText }: WorkerDeps, id: number): Promise<void> {
  const alert = await claimAlert(db, id, now(), config.webUrl);
  if (!alert) return;
  let channel: string;
  try {
    channel = await send(config, alert.text, alert.tries);
  } catch (error) {
    const wait = await markFailed(db, alert, messageOf(error), now());
    log('alert_not_sent', { id, tries: alert.tries + 1, error: messageOf(error), retryInMs: wait });
    if (wait !== null) await announceAlerts(queue, [id], wait);
    return;
  }
  await markSent(db, id, channel, now());
}
