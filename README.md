# app-job-trigger

Starts the timed GitHub Actions data jobs of the private app repos in the `njtek` org, and of the public india-open-data mirrors they read. A fine-grained token reaches one owner only, so there are two tokens: one owned by `NishantJh` for india-open-data and this repo, and one owned by `njtek` for the app repos.

## Cloudflare Worker (on-time starts)

GitHub runs timed jobs hours late, so `worker/` holds a Cloudflare Worker that wakes every
5 minutes (one Cron Trigger, inside the free plan) and starts each job at its India time:

| App | Workflow | When (IST) |
|-|-|-|
| india-open-data | rbi-regs.yml | 06:20 daily |
| india-open-data | liquidity.yml | 10:35, Monday to Saturday |
| RBIRegHelper | crawl.yml | 08:50 daily, after the RBI mirror |
| FXForecaster | fxforecaster.yml in this repo (mode refresh) | Monday 06:00 |
| LiquidityLens | data.yml | 11:15, Monday to Saturday, after the liquidity mirror |
| VakraX | vakrax.yml in this repo (mode daily: data, export, alert) | 19:00, Monday to Friday |
| VakraX | vakrax.yml in this repo (mode weekly: Telegram digest) | 09:00 Sunday |
| PricePulseIndia | refresh-data.yml | CPI 16:05 and 16:35 on the 12th-15th; WPI 12:05 and 12:35 on the 14th-17th; Service PPI 12:05 and 12:35 on the 24th-27th of Feb, May, Aug, Nov. Its own check runs only on the release day. |

Change times in `worker/src/schedule.js`. Run the tests with `cd worker && npm test`.

### Set up (once)

1. Merge PricePulseIndia's release-day PR first: the Worker sends it a `release` input that
   older versions of that workflow refuse.
2. Cloudflare dashboard > Workers & Pages > Create > Import a repository > pick
   `app-job-trigger`. Set **Root directory** to `worker` and keep the deploy command
   `npx wrangler deploy`. Deploy.
3. The Worker's **Settings > Variables and Secrets** > Add > type **Secret**, twice:
   - `GH_TOKEN`: the same token as this repo's `APPS_TRIGGER_TOKEN` secret. Owner `NishantJh`,
     Actions read and write on india-open-data and app-job-trigger.
   - `GH_ORG_TOKEN`: the same token as this repo's `APPS_TRIGGER_ORG_TOKEN` secret. Resource
     owner `njtek`, Actions read and write on RBIRegHelper, LiquidityLens, PricePulseIndia,
     FXForecaster and VakraX.
4. Check the Worker's **Settings > Trigger events** shows `*/5 * * * *`. Starts appear under
   its logs and under each app's Actions tab.
5. After a few days of on-time starts, delete the `schedule:` block in
   `.github/workflows/start-app-jobs.yml` and the apps' own `schedule:` timers, keeping
   `workflow_dispatch` so jobs can still be run by hand.

## GitHub timer (backup)

`.github/workflows/start-app-jobs.yml` still starts the jobs on GitHub's own timer until step 5.
Run it by hand from the Actions tab to start one app or all of them.

## FXForecaster runner

FXForecaster's private repo ran out of Actions minutes, so its jobs run here, where public-repo
minutes are free. `.github/workflows/fxforecaster.yml` checks out `njtek/FXForecaster` with a
token and runs its `scripts/offsite.sh`. No model code is stored in this repo, but the run logs
are public: the weekly refresh prints only a summary, and the `backtest` mode prints the model
leaderboard.

Modes (Actions tab > FXForecaster > Run workflow):

- `refresh`: run every model on the latest data, publish to the `forecast-data` branch, deploy the site. The Worker starts it every Monday at 06:00 IST.
- `deploy`: rebuild the site with the latest published forecasts, for example after a change to the page is merged.
- `checks`: lint, unit tests, web build and browser tests for the branch in `ref`.
- `backtest`: print the model leaderboard for the branch in `ref`.

### Set up (once)

1. Create a fine-grained token: GitHub > Settings > Developer settings > Fine-grained tokens >
   Generate new token. Resource owner: `njtek`. Repository access: Only select repositories > `FXForecaster`.
   Permissions: Contents, Read and write. Copy it.
2. This repo > Settings > Secrets and variables > Actions > New repository secret, four times:
   `FXF_TOKEN` (the token from step 1), and `FRED_API_KEY`, `CLOUDFLARE_API_TOKEN` and
   `CLOUDFLARE_ACCOUNT_ID` with the same values as in FXForecaster's secrets.
3. Keep `app-job-trigger` in the repositories of the personal token in this repo's
   `APPS_TRIGGER_TOKEN` secret and the Worker's `GH_TOKEN` (Actions read and write), so they can
   start this workflow.
4. Run the workflow once by hand with mode `refresh` to check it end to end.

## VakraX runner

VakraX's scheduled work runs here on GitHub's runners (free minutes), so it works when the home runner is off.
`.github/workflows/vakrax.yml` checks out `njtek/VakraX` and runs its `scripts/daily.sh` (daily or weekly). Nothing
is published to this repo: NSE's data and the app's output go only to VakraX's R2 bucket, and the logs print no
market calls.

### Set up (once)

1. Edit the njtek token in `APPS_TRIGGER_ORG_TOKEN` (GitHub > Settings > Developer settings > Fine-grained tokens):
   add Repository permissions > Contents: Read-only, keeping VakraX in its repositories.
2. This repo > Settings > Secrets and variables > Actions: add `TELEGRAM_BOT_TOKEN` (same value as in VakraX).
   `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and `FRED_API_KEY` are already here; the Cloudflare token needs
   Workers R2 Storage: Edit, which the "Edit Cloudflare Workers" template has.
3. Run it once by hand: Actions > VakraX > Run workflow (mode daily).
