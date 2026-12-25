# Decisions

Each one: what was chosen, why, and what was rejected.

## Checks and incidents

**One time slot gives one check.** The second try after 20 seconds is part of the same check, which fails only if both tries fail. So "3 failed checks" means three slots, and the alert comes 10 to 15 minutes after a site breaks, plus about 20 seconds. *Rejected:* counting each try, which would call a 40-second problem "down".

**Daily sites are judged on one check.** They get three tries a minute apart, and are up again after one good check. Waiting for two would take two days.

**"Checker problem" needs three failing sites, at least two of them newly failing.** With one or two sites, "all failed" says nothing. If most sites were already down, one more is probably real. Sites that were not due are opened as witnesses, or a GitHub Pages outage in a run with only GitHub sites due would look like our own fault. Those checks are saved as "unknown" and do not count.

**The six failure types stay as the brief names them.** A refused private address is `connect` with the word "Refused". Too many redirects is `status`. A page that stops halfway is `connect`.

**IST days.** Daily rows and "today" follow Indian time, because the owner reads them. Everything is stored in UTC.

**A slow wake is "asleep".** This applies only to sites marked as sleeping, when a good answer took over 10 seconds. It counts as up. *Not known:* whether Render sometimes answers with its own loading page. If so, set a required text for those two sites.

## Alerts

**The alert is saved with the incident, then sent.** The queue only carries its number. *Rejected:* sending from the checker, which would lose the alert in a crash.

**At least once, not exactly once.** If a worker dies in the moment after Telegram accepts a message and before the database knows, the message is sent again 45 seconds later. Telegram has no way to say "ignore this if you have seen it". Twice is better than never.

**Error alerts stop at 7 an hour, all alerts at 10.** Otherwise a burst of new errors could use up the hour and hold back "site down".

## Errors

**Digits in function names count, digits in messages and file names do not.** `f1` and `f2` are different functions. *Rejected:* removing all digits, which merged them.

**The queue message id is saved in the same transaction as the counts.** *Rejected:* SQS FIFO queues. They remove duplicates for five minutes only, and the database is still needed for exact counts.

**The allowance is counted in the database**, with one atomic update for each request. *Rejected:* memory, because every Lambda copy has its own. A copy does remember that a site is over its limit, so a flood does not reach the database. The number of dropped reports is therefore a close minimum, not exact.

**The origin check only stops browsers.** Anyone can fake the header outside one. That is why the rate limit, the size limit and the second clean-up exist.

**A replaced key works for up to a minute more**, because each API copy remembers keys that long.

## Database

**`check_result` uses site and time as its primary key**, not a separate index. With a separate index, TiDB read the whole table for "the last 24 hours of every site". It also makes a second check for one slot impossible. `EXPLAIN` shows `range` on `PRIMARY` in MySQL and `TableRangeScan` in TiDB; a test checks both.

**Two tables more than the brief lists.** `setting` has one row: quiet hours and the last finished run. `intake_usage` holds the allowances.

**"Read committed" transactions, tried again when the database asks.** MySQL reports deadlocks and TiDB reports write conflicts. Both mean "nothing was saved, try again".

**No foreign keys.** They add locks to the busiest writes. Removing a site deletes its rows in one transaction.

## Tools

**TypeScript 6, not 7.** The linter did not support 7 when this was built.

**zod with Nest's own validation.** Nest 12 accepts such schemas directly. *Rejected:* `nestjs-zod`, which did not support Nest 12, and `class-validator`, which would describe each shape twice.

**Every dependency is injected by name.** esbuild does not produce the type information Nest would guess from.

**One known warning in a development tool.** `pnpm audit` lists a moderate problem in an old esbuild inside `drizzle-kit`. It concerns esbuild's development server, which is never started here, and nothing of it is deployed.

**A small `runtime` package.** The checker, worker and API need the same settings, queue client and log line.

**Fonts are bundled.** The dashboard loads nothing from other companies.

## AWS

**Secrets are in Parameter Store.** Standard values are free, and they do not show in the Lambda console. *Rejected:* Secrets Manager, which has a monthly price for each secret.

**A function URL, open to the internet.** Other sites must reach the intake. *Rejected:* API Gateway, which is not free for good.

**Limits on Lambda copies are off by default.** New accounts may have too few copies to set any aside, and the deploy would fail. `LIMIT_COPIES=1` turns them on. The worker is always limited to 2 at once through the queue's own setting.

**The remove command keeps `CDKToolkit` if any other stack is in the region**, because other CDK projects need it.

**The dashboard knows the API's address, not the other way round.** A Lambda cannot be told its own address in the same deploy that creates it.

## Watching the watcher

**A GitHub job, four times a day.** It is slower and less exact than the main checks: it may start late, notices a stop only at its next run, and GitHub pauses scheduled jobs in public repositories after 60 days without activity. It is there for one case: Night Watch itself has stopped, so nothing else would tell you.
