# Steps only you can do

These need your own accounts. Steps 1 to 4 were followed on 30 December 2026 to put the live version online. Do them in order. Allow about two hours. Commands are for PowerShell, in the project folder.

**Before you start,** make your settings file. Git ignores it. Never send it to anyone.

```powershell
Copy-Item .env.aws.example .env.aws
```

Put your own email after `ALERT_EMAIL=`. Each step below tells you which other lines to fill in.

You also need the dashboard's address before it exists. Think of a free Vercel project name, such as `night-watch-` and a word, and write `WEB_URL=https://<that name>.vercel.app`. Step 5 says what to do if the name is taken.

Menu names were read in the official documents on 25 December 2026. Companies move things, so a name may differ a little.

## 1. Telegram bot

1. In Telegram, open **@BotFather** and send `/newbot`. Choose a name, then a username that ends in `bot`.
2. Copy the token it gives you to `TELEGRAM_BOT_TOKEN=`.
3. Open your new bot and send it any message, such as `hello`. A bot cannot write to you first.
4. Run this. It asks for the token, so the token does not stay in your command history:

   ```powershell
   $t = Read-Host 'Bot token'; (Invoke-RestMethod "https://api.telegram.org/bot$t/getUpdates").result.message.chat | Select-Object id, first_name
   ```

5. Copy the `id` to `TELEGRAM_CHAT_ID=`. If nothing is shown, send the bot another message and try again.

*Optional second channel:* on a Discord server of yours, make a webhook (Server Settings > Integrations > Webhooks; this menu could not be checked) and copy its address to `DISCORD_WEBHOOK_URL=`.

## 2. GitHub sign-in

1. On GitHub: profile picture > **Settings** > **Developer settings** > **OAuth apps** > **New OAuth App**.
2. Fill in:
   - Application name: `Night Watch`
   - Homepage URL: your `WEB_URL`
   - Authorization callback URL: your `WEB_URL` followed by `/api/auth/github/callback`
3. Choose **Add callback URL** and add `http://localhost:3100/api/auth/github/callback`. This is only for trying GitHub sign-in on your computer. Local work normally uses a test sign-in.
4. **Register application**. Copy the Client ID to `GITHUB_CLIENT_ID=`.
5. Generate a client secret and copy it to `GITHUB_CLIENT_SECRET=`.
6. Find your user number and copy it to `OWNER_GITHUB_ID=`. Only this number can sign in.

   ```powershell
   (Invoke-RestMethod https://api.github.com/users/diptyajeet).id
   ```

## 3. TiDB Cloud Starter

1. Sign up at [tidbcloud.com](https://tidbcloud.com). The free allowance needs no card.
2. **Create Resource** > **Starter**. Choose AWS and the region nearest to India that is offered. **Write the region down.** Use the same one for AWS in step 4, because each check talks to the database many times.
3. Open the new instance > **Connect** > **Generate Password**. Note the host, user name and password. The user name has a dot in it, such as `abc123.root`.
4. Fill in `DATABASE_URL=mysql://USER:PASSWORD@HOST:4000/night_watch`
5. Make the tables, then add your twelve sites:

   ```powershell
   pnpm live:migrate
   ```

   ```powershell
   pnpm live:seed
   ```

## 4. AWS

### The account

1. Sign up at [aws.amazon.com](https://aws.amazon.com). It asks for a card and offers two plans:

   | | Free plan | Paid plan |
   |---|---|---|
   | Can you be charged? | No | Yes, for use beyond the free limits |
   | How long | Ends after **6 months**, or when the credits run out. Then the account closes, and its content is kept for 90 days | No end |
   | Credits | 100 US dollars, and up to 100 more | The same |
   | Always-free limits | Yes | Yes |

   **Start with the Free plan**, and put a reminder in your calendar for month 5. By then [COSTS.md](COSTS.md) will show your real use, and you can move to the Paid plan if it is near zero.

2. Sign in as the root user. Account name > **Security credentials** > **Multi-Factor Authentication (MFA)** > **Assign MFA device**. Do **not** create access keys for root.
3. Make a user for daily work: **IAM** > **Users** > **Create user**. Give it access to the console, and these two policies: `AdministratorAccess` and `SignInLocalDevelopmentAccess`. Give it an MFA device too. Then sign out of root, and use this user from now on.

### Your computer

4. Install [AWS CLI](https://aws.amazon.com/cli/) 2.32 or later. Then sign in through the browser. This leaves no permanent keys on your computer:

   ```powershell
   aws login --profile nw-signin
   ```

   Sign in as the user from step 3, not as root: CDK cannot use its deploy roles as root. If the browser keeps offering root, open the address in a private window.

5. Make a second profile that hands this sign-in to every tool. Use the region from step 3:

   ```powershell
   aws configure set credential_process "aws configure export-credentials --profile nw-signin --format process" --profile night-watch
   ```

   ```powershell
   aws configure set region ap-southeast-1 --profile night-watch
   ```

   ```powershell
   $env:AWS_PROFILE = 'night-watch'
   ```

   Repeat the last command in each new PowerShell window. Run `aws login --profile nw-signin` again when it says the sign-in has ended (12 hours).

### Deploy

6. Only the first time, let CDK prepare the account:

   ```powershell
   pnpm --filter @nw/infra exec cdk bootstrap
   ```

7. Deploy. It builds the Lambdas, saves your settings encrypted, shows what it will change in permissions, and asks before it goes on.

   ```powershell
   pnpm aws:deploy
   ```

8. It ends with `NightWatch.ApiUrl = https://....lambda-url....on.aws/`. Open that address with `heartbeat` at the end. Within 5 minutes it should say `"ok":true`.
9. AWS emails you when the month's bill passes 1 US dollar. This only warns. **It does not stop spending.**

Run `pnpm aws:deploy` again after any change to `.env.aws` or the code.

To remove everything from AWS later:

```powershell
pnpm aws:remove
```

## 5. Dashboard on Vercel

1. Put the project on GitHub, in a repository called `night-watch`. Look at the **Actions** tab: the checks should pass.
2. On Vercel: **Create New** > **Project** > import the repository. Use the project name you chose at the start.
3. **Root Directory** > **Edit** > `apps/web`.
4. **Environment Variables:** add `API_URL` with the address from step 4, without the last `/`. The dashboard needs no other setting. All secrets stay on AWS.
5. Deploy. If Vercel gave it another address, correct `WEB_URL` in `.env.aws`, run `pnpm aws:deploy`, and correct the callback URL from step 2.
6. Open the dashboard and sign in with GitHub. Then check that a private window can open `/status`, but is asked to sign in everywhere else.
7. Turn on the heartbeat: on GitHub, repository **Settings** > **Secrets and variables** > **Actions** > **Variables** > new variable `NIGHT_WATCH_API_URL`, with the same address. Then **Actions** > **Heartbeat** > **Run workflow**. It should pass.

## 6. Prove that alerts arrive

1. **Settings** > **Send a test alert**. It should reach Telegram within seconds.
2. **Settings** > **Add a site**. Name: `Alarm test`. Address: `https://diptyajeet.github.io/this-page-does-not-exist/`. Turn off "Show it on the public status page".
3. Wait 10 to 16 minutes. **One** DOWN message should arrive, saying it answered 404.
4. Change its address to `https://diptyajeet.github.io/nexus/`. In 5 to 11 minutes, **one** UP AGAIN message should arrive.
5. Remove the test site.

If nothing arrives, look at **Settings** > **Messages**, then at the worker's log in AWS CloudWatch.

## 7. Collect errors from your sites

1. Start with one site. **Settings** > the site > **Collect errors**. Copy the line and paste it inside `<head>`.
2. Open that site, and in the browser's console run:

   ```js
   setTimeout(() => { throw new Error('Night Watch test') })
   ```

   It should appear under **Errors** and in Telegram.
3. If that site sends a Content-Security-Policy header, allow the dashboard's address under `script-src` and the API's address under `connect-src`.
4. Wait a quiet week. Fix, resolve or ignore what turns up. Then add the others, one at a time.

For a Node.js server, run `pnpm --filter @nw/reporter build` and copy `packages/reporter/dist/node.js` into the server's project:

```js
import { nightWatch } from './node.js';
const report = nightWatch('https://<API address>/intake/<site key>', 'https://<the site>');

// In Express, after the routes:
app.use((error, request, response, next) => { report(error); next(error); });
```

`report` never throws and never waits. A crash that stops the whole server at once may end before the report is sent.

## After one week

- Fill in the table in [COSTS.md](COSTS.md) with the real SQS number.
- Look at the request units in TiDB Cloud. They were not measured before.
- Check that both Render sites show one check a day.
