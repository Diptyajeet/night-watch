# How it works

```mermaid
flowchart LR
    T["EventBridge Scheduler<br/>every 5 minutes"] --> C["checker (Lambda)"]
    C -->|opens| S["Your sites"]
    C -->|"checks, incidents and alerts,<br/>in one transaction"| D[("MySQL / TiDB")]
    C -->|"alert number"| Q["SQS queue"]
    S -->|"error reports"| A["api (NestJS, Lambda)"]
    A -->|"cleaned reports"| Q
    Q --> W["worker (Lambda)"]
    Q -.->|"after 5 failed tries"| X["Dead-letter queue"]
    W -->|"counts and groups"| D
    W --> M["Telegram, then Discord"]
    D --> A
    A --> V["web (Next.js, Vercel)<br/>dashboard and status page"]
    G["GitHub Actions<br/>4 times a day"] -->|"/heartbeat"| A
```

| Folder | What is in it |
|---|---|
| `packages/core` | The rules: when a site is down, how errors are grouped, what is hidden, when an alert waits. No network, database or clock |
| `packages/db` | Tables, migrations and every query that must be exact |
| `packages/runtime` | Settings, the queue client and logging, shared by the three back-end apps |
| `packages/reporter` | The script other sites add, and a version for servers |
| `apps/checker`, `apps/worker`, `apps/api` | Each has a Lambda entry (`lambda.ts`) and a local one (`local.ts` or `main.ts`) |
| `apps/web` | Dashboard and status page |
| `apps/naughty` | A test site that can be slow, broken, endless or hanging. Also a pretend Telegram and Discord |
| `infra` | Everything on AWS, in code |

## The path of one check

1. The scheduler starts the checker. It reads the sites and works out each one's **time slot**: the current 5, 15 or 1,440 minute period.
2. It **claims** each due site: "set the claimed slot to 14:05 if it is earlier than 14:05". Only one run can succeed, so runs that overlap never check a site twice for one slot.
3. It opens the claimed sites side by side, ten at a time. Daily sites are outside that limit, because they may take minutes.
4. Opening a page (`apps/checker/src/open-page.ts`): look up the name, refuse if **any** address is private, then connect to exactly the address that was checked. Each redirect starts again from the lookup. Reading stops at 1 MB, and the whole page has one time limit.
5. A failed page is tried again after 20 seconds. Only the last answer counts.
6. If every site failed, the checker suspects itself. It also opens the sites that were not due, as witnesses. If those fail too, it opens one "checker problem", and the checks are saved as "unknown", which uptime ignores.
7. In **one transaction**: save the check, update the site's streak, open or close the incident, and save the alert.
8. It puts the alert's number on the queue. If that fails, nothing is lost: each run also sends out alerts that are still waiting in the database.
9. The worker claims the alert, sends it, and marks it sent.

A site is down after 3 failed checks in a row and up again after 2 good ones. A daily site is down after one check with three tries.

## The path of one error

1. A script on the site breaks. The reporter hides emails, tokens, long numbers and passwords, cuts addresses at `?` and `#`, and waits a moment to send several errors together. It also sends when the page closes.
2. `POST /intake/<site key>`. Each step is cheaper than the next one: size (32 KB), key and origin, shape, then the site's allowance (120 a minute, 2,000 a day). Reports over the allowance are counted and dropped.
3. The API hides private data **again**, because anyone can send a report without our script. Then it queues the message and answers.
4. The worker works out the group: site, error type, and the top three frames of the site's own code, without line numbers and ids.
5. In **one transaction**: save the message's id, add to the group's count, keep up to 20 examples, and save an alert if the group is new or came back. If the id is already there, this is a second delivery, and nothing changes.

## Once a day

At 01:30 IST the worker writes one summary row for each site and day, then deletes checks older than 30 days, examples older than 14 days, and old message ids and sessions. A day is always counted in full from its checks before they are deleted, so running it twice gives the same rows.

## Who can reach what

- Public: `/intake`, `/status`, `/heartbeat`, and the sign-in routes. Everything else needs the owner's session.
- The browser talks only to the dashboard's own address, which passes requests on to the API. The session cookie is first-party, `HttpOnly` and `SameSite=Lax`. Changes must also carry the dashboard's origin.
- The database holds a hash of the session token, not the token.
- On AWS, secrets are encrypted in Parameter Store and read when a Lambda starts.
