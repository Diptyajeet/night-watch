# What it costs

**Expected bill: 0 US dollars a month, or at most a cent for storage.** Nothing in `infra/` has a fixed monthly price. `infra/test/stack.test.ts` fails if anything outside a short list of pay-per-use parts is added.

Free limits were read from the official pages on 25 December 2026. Check them again before deploying.

| Service | Free each month | Expected use | How it was worked out |
|---|---|---|---|
| Lambda requests | 1,000,000 | about 10,000 to 30,000 | 8,640 checker runs, 30 daily jobs, then your visits, error reports and alerts |
| Lambda time | 400,000 GB-seconds | about 7,000 to 60,000 | See below |
| SQS requests | 1,000,000 | **259,000 to 648,000** | See below |
| EventBridge Scheduler | 14,000,000 starts | 8,670 | One start every 5 minutes, one a night |
| CloudWatch Logs | 5 GB | a few MB | One short line for each run. Kept 7 days |
| Parameter Store, standard | free | up to 9 values | |
| Budget with email | free | 1 | |
| TiDB Cloud Starter | 5 GiB of rows, 50 million request units | about 63,000 checks | Request units were **not** measured. Look at them after a week |
| Vercel Hobby | personal, non-commercial use | one person | |

## SQS: the number to watch

Lambda keeps asking the queue "anything new?" even when nothing happens, and every question counts as a request.

- With long polling, one question waits up to 20 seconds, so one reader asks 3 times a minute: 129,600 times in 30 days.
- AWS starts with 5 readers and may drop to 2 when the queue is quiet. Its documents do not promise when.
- So an idle month is between **259,200** (2 readers) and **648,000** (5 readers) requests.

Real messages add little: about 3 requests each (send, receive, delete). Even 50,000 messages stay under the limit.

This is why there is one main queue, and why nothing reads the dead-letter queue. A second queue with a reader could double the number and pass the free limit. Beyond it, AWS lists 0.40 US dollars for each extra million.

**After a week, compare.** In the AWS console: Billing and Cost Management > Free tier. Or CloudWatch > Metrics > SQS > `NumberOfEmptyReceives` for the main queue. A week should show about 60,000 to 151,000 empty receives. Write the real number here:

| Week of | Empty receives in 7 days | Month at that rate |
|---|---|---|
| 30 December 2026 _(went online; not measured yet)_ | | |

## Lambda time

GB-seconds are memory multiplied by running time.

| Part | Sum | GB-seconds |
|---|---|---|
| Checker, all sites well | 8,640 runs × 3 s (a guess) × 0.25 GB | 6,500 |
| Checker, one site down all month | 8,640 runs × 27 s × 0.25 GB | 58,000 |
| Sleeping sites | 30 runs × up to 8 minutes × 0.25 GB | 3,600 at most |
| API | 10,000 answers × 0.3 s × 0.5 GB | 1,500 |
| Worker | 5,000 batches × 0.5 s × 0.25 GB | 600 |

## What could still cost money

- **Someone floods the API.** Its address is public. Reports over the limit are dropped before the queue, but each one is still a Lambda request. Past the free million, Lambda charges by request and by time. The budget email warns you. `LIMIT_COPIES=1` caps how fast it can grow, if your account allows it.
- **Files from deploying.** `cdk bootstrap` makes a storage bucket. Each deploy adds about 2 MB. A hundred deploys come to well under a cent a month.
- **A budget only warns.** It does not stop spending, and the figures behind it are updated only a few times a day.
- **The AWS account itself.** The Free plan ends after 6 months, or when its credits run out. See step 4 of [OWNER_STEPS.md](OWNER_STEPS.md).

## Taking it all down

`pnpm aws:remove` deletes the stack, the saved settings and, if no other project uses it, what `cdk bootstrap` made. TiDB Cloud and Vercel are removed on their own sites.
