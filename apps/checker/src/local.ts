import { connect } from '@nw/db';
import { createQueue, log, messageOf, readConfig } from '@nw/runtime';
import { runChecks } from './run.ts';

// Stands in for EventBridge: starts a run every five "minutes", plus one at once for new sites.
const config = readConfig(process.env);
const { db } = connect(config.databaseUrl);
const queue = createQueue(config);
const run = () =>
  runChecks({ db, queue, config }).then(
    ({ checked }) => checked && log('run_finished', { checked }),
    (error: unknown) => log('run_failed', { error: messageOf(error) }),
  );
void run();
setInterval(run, Math.min(5 * config.minuteMs, 30_000));
