<div align="center">

# Night Watch

**Watches your websites, groups their errors, and sends one clear message when something breaks.**

### [See the live status page](https://night-watch-diptyajeet.vercel.app/status)

[![Checks](https://github.com/diptyajeet/night-watch/actions/workflows/ci.yml/badge.svg)](https://github.com/diptyajeet/night-watch/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![AWS CDK](https://img.shields.io/badge/AWS-Lambda%20%2B%20SQS%20%2B%20CDK-232F3E)
![MySQL and TiDB](https://img.shields.io/badge/tested%20on-MySQL%20and%20TiDB-4479A1?logo=mysql&logoColor=white)

[Live](#live) · [Quick start](#quick-start) · [How it works](#how-it-works) · [Measured results](#measured-results) · [Limitations](#limitations) · [Documents](#documents)

<img src="docs/images/now.png" alt="The Now screen. The headline says Shop is down, above a list of four sites with their last 24 hours." width="820">

</div>

> The pictures show a local copy with made-up history. Shop was broken on purpose. For the real thing, open the [live status page](https://night-watch-diptyajeet.vercel.app/status).

## Live

Night Watch has been online since 30 December 2026. It watches twelve of my own sites.

| | |
|---|---|
| **[Status page](https://night-watch-diptyajeet.vercel.app/status)** | Open to everyone. Shows which sites are up, and up to 90 days of history |
| **[Dashboard](https://night-watch-diptyajeet.vercel.app)** | Only the owner can sign in, with GitHub. To try it yourself, use the [quick start](#quick-start) |

The checker, worker and API run on AWS Lambda in Singapore, the database on TiDB Cloud Starter in the same region, and the dashboard on Vercel. In its first round it found two sites that really were down, and sent one Telegram message for each. Once they were fixed, it closed both incidents and sent one UP AGAIN message for each.

## Why

A monitor that cries wolf gets ignored, and one that misses a message is useless. Night Watch is a small service for one person that takes both problems seriously: it asks for proof before it calls a site down, and it saves every alert before it tries to send it.

## Features

| | |
|---|---|
| **Uptime checks** | Every 5 or 15 minutes, or once a day for sites on a free host that sleeps. Tells apart DNS, connection, certificate, timeout, status and wrong-page failures |
| **Few false alarms** | Three failed checks in a row open an incident, two good ones close it. If *every* site fails at once, it reports a problem with itself, not with your sites |
| **One alert each way** | Telegram first, Discord as a backup. Quiet hours, at most 10 messages an hour, and none lost if a worker crashes |
| **Error tracking** | A script of about 1 KB for your sites. The same errors are grouped and counted exactly, even when a message arrives twice |
| **Private by design** | Emails, tokens, passwords and long numbers are hidden in the browser and again on the server. No cookies, form contents or IP addresses are collected |
| **Safe checker** | Refuses private and internal addresses, also behind redirects and changing DNS answers |
| **Dashboard and status page** | Dark and light, works on a phone and with a keyboard, and passes automatic WCAG AA checks |
| **Made to cost nothing** | Uses pay-per-use services only, within their free limits. A test fails if anything with a fixed monthly price is added |

## Screens

| A site: uptime, speed and incidents | An error, with private values hidden |
|---|---|
| <img src="docs/images/site.png" alt="A site's page with its uptime over 90 days, a speed chart for the month, and past incidents."> | <img src="docs/images/error.png" alt="An error's page with how often it was seen, buttons to resolve or ignore it, and the trace."> |
| **The public status page, light theme** | **On a phone** |
| <img src="docs/images/status.png" alt="The status page. Four sites, each with 90 days of bars."> | <div align="center"><img src="docs/images/phone.png" alt="The Now screen on a phone." width="220"></div> |

## Quick start

You need [Docker](https://www.docker.com), [Node.js 24](https://nodejs.org) or later, and [pnpm](https://pnpm.io). No account, key or cloud is needed.

```sh
git clone https://github.com/diptyajeet/night-watch.git
cd night-watch
docker compose up -d --wait
pnpm install
pnpm dev
```

Open <http://localhost:3100> and choose **Sign in locally**. Four pretend sites are already there. For 90 days of made-up history, run `pnpm --filter @nw/db demo`.

On Windows, use a folder with a short path. Very long paths stop one of the build tools.

<details>
<summary><b>Break a site and watch the alert arrive</b></summary>

```sh
curl -X POST localhost:4600/control/shop -H "content-type: application/json" -d "{\"mode\":\"error\"}"
```

After 10 to 15 minutes, one message appears in the pretend Telegram at <http://localhost:4600/messages>. Send `"mode":"ok"` to repair the site, and one more follows.

</details>

<details>
<summary><b>All commands</b></summary>

| Command | What it does |
|---|---|
| `pnpm test` | All tests, on MySQL. For TiDB: `docker compose --profile tidb up -d`, then set `TEST_DATABASE=tidb` |
| `pnpm e2e` | Breaks and repairs a site in a real browser. First time: `pnpm exec playwright install chromium` |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Code checks and the production build |
| `pnpm lambdas:try` | Runs the built Lambdas in AWS's own Lambda image, without an AWS account |
| `pnpm synth` | Builds the AWS setup without deploying it |
| `pnpm aws:deploy`, `pnpm aws:remove` | Puts it on AWS, and removes all of it again |

</details>

To put your own copy online, follow [the owner steps](docs/OWNER_STEPS.md).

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

Four problems shaped the design:

1. **Not losing an alert.** The alert is saved in the same transaction as the incident, then sent. A crash between the two loses nothing.
2. **Messages that arrive twice.** SQS may deliver a message again. Its id is saved together with the counts, so the second delivery changes nothing.
3. **Counting under load.** Rows are locked in a fixed order and the database does the adding, so parallel workers cannot overwrite each other.
4. **Opening addresses safely.** The checker connects to the exact IP address it has checked, and checks again after every redirect.

| Part | Built with |
|---|---|
| Checker, worker, API | TypeScript, NestJS, AWS Lambda, SQS, EventBridge Scheduler |
| Database | Drizzle on **MySQL 8.4** locally, **TiDB Cloud Starter** when live. TiDB is MySQL-compatible but is not MySQL |
| Dashboard | Next.js, React, Tailwind CSS |
| AWS setup | AWS CDK |
| Tests | Vitest, fast-check, Playwright, axe |

```text
apps/       checker, worker, api, web, and naughty (a site that misbehaves on purpose)
packages/   core (the rules), db, runtime, reporter (the script for other sites)
infra/      everything on AWS, in code
e2e/        browser tests
docs/       the documents below
```

## Measured results

**Live on AWS,** in the first hour, on 30 December 2026. This is a small sample.

| What | Result |
|---|---|
| From deciding a site is down to Telegram accepting the message | 3.1 s and 4.0 s, two alerts. Both include a cold start of the worker |
| From seeing a site is up again to Telegram accepting the message | 2.9 s and 3.3 s, two alerts |
| A round of 6 to 10 sites | 0.5 to 1.0 s, 9 rounds |
| API cold start, with its first answer | 1.4 to 2.5 s, 4 starts |

**On one Windows 11 computer** with 12 processor threads, on 25 December 2026.

| What | Result |
|---|---|
| From breaking a site to the alert, at normal speed | 13 min 49 s, one message |
| Errors handled in a second, all in 7 groups, 20 at a time | 293 to 685 on MySQL, 254 to 356 on TiDB. It changed with how busy the computer was |
| 5,000 reports in 1,000 messages, a fifth sent twice | Counted exactly, on both databases |
| Reporter script | 1,082 bytes compressed |
| API cold start in AWS's Lambda image: start-up, first database connection and first answer | about 0.5 s in the middle of 15 starts, from 434 ms to 4.4 s. The slowest came while the computer was busy |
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

- Anything that takes longer than the first hour online, such as the nightly job.
- Collecting errors from a real site. None of the twelve sends them yet.
- Turning away a different real GitHub account on the live version. This was tested with made-up answers from GitHub. The owner's own sign-in works live.
- The remove command against a real account. It was tested against a pretend AWS only.
- Real Discord. Messages went to a local stand-in.
- What Render's free sites answer while they wake up. Both were really down when first checked.
- The real number of SQS requests and TiDB request units in a month. [docs/COSTS.md](docs/COSTS.md) has the estimate.
- Browsers other than Chromium, and real screen readers. The automatic accessibility checks pass.

## Documents

| | |
|---|---|
| [Architecture](docs/ARCHITECTURE.md) | The path of one check and of one error |
| [Decisions](docs/DECISIONS.md) | What was chosen, why, and what was rejected |
| [Study guide](docs/STUDY_GUIDE.md) | The hard parts, explained simply |
| [Costs](docs/COSTS.md) | The expected use of each free limit |
| [Owner steps](docs/OWNER_STEPS.md) | How to put it online |

## License

[MIT](LICENSE)
