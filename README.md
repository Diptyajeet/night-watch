# Night Watch

A small monitoring service for one person. It opens your sites on a schedule, collects their errors, and sends one clear message when something breaks and one when it works again.

![The Now screen. The headline says Shop is down, above a list of four sites with their last 24 hours.](docs/now.png)

*The Now screen on a local copy, with made-up history. Shop was broken on purpose.*

- **Checks** each site every 5 or 15 minutes, or once a day for sites on a free host that sleeps.
- **Incidents** open after 3 failed checks in a row, and close after 2 good ones.
- **Alerts** go to Telegram, then Discord. One when a site breaks, one when it recovers, at most 10 an hour.
- **Errors** from your sites are grouped, counted exactly, and cleaned of emails, tokens, passwords and long numbers.
- **Status page** that anyone can open, with 90 days of history.

## Run it

You need [Docker](https://www.docker.com), [Node.js 24](https://nodejs.org) or later, and [pnpm](https://pnpm.io). No account, key or cloud is needed.

```sh
docker compose up -d --wait
pnpm install
pnpm dev
```

Open <http://localhost:3100> and choose the local test sign-in. Four pretend sites are already there. To fill in 90 days of made-up history, run `pnpm --filter @nw/db demo`.

Break one, and wait 10 to 15 minutes for the alert:

```sh
curl -X POST localhost:4600/control/shop -H "content-type: application/json" -d "{\"mode\":\"error\"}"
```

Messages go to a pretend Telegram: <http://localhost:4600/messages>. Send `"mode":"ok"` to repair the site.

| Command | What it does |
|---|---|
| `pnpm test` | All tests, on MySQL. For TiDB: `docker compose --profile tidb up -d`, then set `TEST_DATABASE=tidb` |
| `pnpm e2e` | Breaks and repairs a site in a real browser. First time: `pnpm exec playwright install chromium` |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | |
| `pnpm lambdas:try` | Runs the built Lambdas in AWS's own Lambda image, without an AWS account |
| `pnpm synth` | Builds the AWS setup without deploying it |

To put it online, follow [docs/OWNER_STEPS.md](docs/OWNER_STEPS.md).

## How it works

```mermaid
flowchart LR
    T["Timer, every 5 minutes"] --> C["Checker"]
    C -->|opens| S["Your sites"]
    S -->|"crash reports"| A["NestJS API"]
    A --> Q["SQS queue"]
    Q --> W["Worker"]
    C --> D[("MySQL")]
    W --> D
    D --> A
    A --> V["Dashboard and status page"]
    C -->|"incident opened or closed"| Q
    W --> M["Telegram or Discord"]
```

TypeScript throughout. NestJS, AWS Lambda, SQS and EventBridge Scheduler, set up with CDK. Next.js, React and Tailwind. Drizzle on **MySQL 8.4 locally**. The live version is meant for **TiDB Cloud Starter, which is a MySQL-compatible service, not MySQL**, so the tests run on both.

- [Architecture](docs/ARCHITECTURE.md): the path of one check and one error
- [Decisions](docs/DECISIONS.md): what was chosen, and what was rejected
- [Study guide](docs/STUDY_GUIDE.md): the hard parts, explained simply
- [Costs](docs/COSTS.md): why it should cost nothing

## Measured

On one Windows 11 computer with 12 processor threads, on 25 December 2026. Not on AWS.

| What | Result |
|---|---|
| From breaking a site to the alert, at normal speed | 13 min 49 s, one message |
| Errors handled in a second, all in 7 groups, 20 at a time | 293 to 685 on MySQL, 254 to 356 on TiDB. It changed with how busy the computer was |
| 5,000 reports in 1,000 messages, a fifth sent twice | Counted exactly, on both databases |
| Reporter script | 1,082 bytes compressed |
| API cold start in AWS's Lambda image: start-up, first database connection and first answer | about 0.5 s in the middle of 15 starts, from 434 ms to 4.4 s. The slowest came while the computer was busy. A real one also has to fetch the code and reach a database further away |
| Reading 90 days for 12 sites | 7 ms on MySQL, 9 to 11 ms on TiDB |
| From a fresh copy to a running dashboard | 36 seconds, with Docker images and packages already downloaded once |

## Limitations

- **All checks come from one place.** It cannot tell a local network problem from a worldwide one. A site can look down here and work everywhere else, or the other way round.
- An alert takes 10 to 15 minutes, on purpose, to avoid false alarms. For the two sites checked once a day, it can take a day.
- If a worker stops in the instant after a message is sent, that message is sent twice.
- Hiding private data works by patterns. A name or a street address in an error message looks like any other text, and stays. Do not put such things in error messages.
- Anyone can copy a site's key and send made-up errors for that site. They are limited to 120 a minute and 2,000 a day, and the key can be replaced.
- Traces from minified code stay minified. Source maps are not used.
- It does not run scripts on the page. A page that loads but then breaks shows up only through the reporter.
- The heartbeat that watches Night Watch itself runs 4 times a day, so it can take 6 hours or more to notice.
- The budget email only warns. It does not stop spending.

## Not tested

- **Nothing has run on AWS, TiDB Cloud or Vercel.** The Lambdas ran in AWS's image on one computer, `cdk synth` passes, and the tests ran on a local TiDB.
- The deploy command, and the remove command against a real account. The remove command was tested against a pretend AWS only.
- Real Telegram and Discord. Messages went to a local stand-in.
- Signing in through the real GitHub. The local test sign-in was used. The GitHub route was tested with made-up answers from GitHub.
- The twelve real sites. None was opened.
- What Render's free sites answer while they wake up.
- The GitHub Actions workflows. The same commands were run by hand.
- The real number of SQS requests and TiDB request units in a month. [docs/COSTS.md](docs/COSTS.md) has the estimate.
- Browsers other than Chromium, and real screen readers. The automatic accessibility checks pass.
