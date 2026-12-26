# app-job-trigger

Starts the timed GitHub Actions data jobs of the apps in the `njtek` org, and of the public india-open-data mirrors they read. Every repo is in `njtek`, so one njtek token (Actions and Contents read and write, all repositories) starts and checks out all of them: the `APPS_TRIGGER_ORG_TOKEN` org secret here and the Worker's `GH_ORG_TOKEN`.

## Cloudflare Worker (on-time starts)

GitHub runs timed jobs hours late, so `worker/` holds a Cloudflare Worker that wakes every
5 minutes (one Cron Trigger, inside the free plan) and starts each job at its India time:

| App | Workflow | When (IST) |
|-|-|-|
| india-open-data | rbi-regs.yml | 06:20 daily |
| india-open-data | liquidity.yml | 10:35, Monday to Saturday |
| RBIRegHelper | rbireghelper.yml in this repo | 08:50 daily, after the RBI mirror; backup 14:15 |
| FXForecaster | fxforecaster.yml in this repo (mode refresh) | 06:00 daily |
| LiquidityLens | liquiditylens.yml in this repo | 11:15, Monday to Saturday, after the liquidity mirror; backup 13:20 |
| VakraX | vakrax.yml in this repo (mode daily: data, export, alert) | 19:00 and 23:45, Monday to Friday; the late run picks up files NSE posts after 19:00 |
| VakraX | vakrax.yml in this repo (mode weekly: Telegram digest) | 09:00 Sunday |
| PricePulseIndia | refresh-data.yml | CPI 16:05 and 16:35 on the 12th-15th; WPI 12:05 and 12:35 on the 14th-17th; Service PPI 12:05 and 12:35 on the 24th-27th of Feb, May, Aug, Nov. Its own check runs only on the release day. |

Change times in `worker/src/schedule.js`. Run the tests with `cd worker && npm test`.

### Set up (once)

1. Merge PricePulseIndia's release-day PR first: the Worker sends it a `release` input that
   older versions of that workflow refuse.
2. The **Deploy Worker** workflow deploys `worker/` with the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`
   org secrets on every merge that changes it; run it by hand from the Actions tab to redeploy. If the Worker
   is also linked to this repo under its **Settings > Build**, disconnect that, so only one thing deploys it.
3. The Worker's **Settings > Variables and Secrets** > Add > type **Secret**: `GH_ORG_TOKEN`, the same njtek token
   as the `APPS_TRIGGER_ORG_TOKEN` org secret (Actions and Contents read and write, all njtek repositories).
4. Check the Worker's **Settings > Trigger events** shows `*/5 * * * *`. Starts appear under
   its logs and under each app's Actions tab.
5. After a few days of on-time starts, delete the `schedule:` block in
   `.github/workflows/start-app-jobs.yml` and the apps' own `schedule:` timers, keeping
   `workflow_dispatch` so jobs can still be run by hand.

## Data health (alerts)

`.github/workflows/data-health.yml` runs `health/check.mjs` at 15:30 and 01:15 IST on GitHub's own timer (not the
Worker, so it notices if the Worker stops). For every job in `worker/src/schedule.js` it looks for a successful run
since the job's last start time (90 minutes' grace; backup starts count for the main one), and it checks that the
india-open-data mirrors finished cleanly and hold recent records. A missed or failed job here or in india-open-data
is started once more (free public minutes); jobs in private repos are only reported. Problems go in one open issue
labelled `data-health`, updated in place and commented on only when the problems change, and closed when all is well.
To get emails, watch this repo (Watch > All activity, or Custom > Issues). Run it by hand from the Actions tab, with
"dry run" to only see the table. Tests: `node --test health/test/*.test.mjs`.

## GitHub timer (backup)

`.github/workflows/start-app-jobs.yml` still starts the jobs on GitHub's own timer until step 5.
Run it by hand from the Actions tab to start one app or all of them.

## FXForecaster runner

FXForecaster's private repo ran out of Actions minutes, so its jobs run here, where public-repo
minutes are free. `.github/workflows/fxforecaster.yml` checks out `njtek/FXForecaster` with a
token and runs its `scripts/offsite.sh`. No model code is stored in this repo, but the run logs
are public: the daily refresh prints only a summary, and the `backtest` mode prints the model
leaderboard.

Modes (Actions tab > FXForecaster > Run workflow):

- `refresh`: run every model on the latest data, publish to the `forecast-data` branch, deploy the site. The Worker starts it every day at 06:00 IST.
- `deploy`: rebuild the site with the latest published forecasts, for example after a change to the page is merged.
- `checks`: lint, unit tests, web build and browser tests for the branch in `ref`.
- `backtest`: print the model leaderboard for the branch in `ref`.

### Set up (once)

1. The njtek token in `APPS_TRIGGER_ORG_TOKEN` checks FXForecaster out: it needs Contents, Read and write, on top
   of Actions (edit the token; no new one).
2. This repo > Settings > Secrets and variables > Actions: `FRED_API_KEY`, `CLOUDFLARE_API_TOKEN` and
   `CLOUDFLARE_ACCOUNT_ID`, with the same values as in FXForecaster's secrets.
3. Run the workflow once by hand with mode `refresh` to check it end to end.

## VakraX runner

VakraX's scheduled work runs here on GitHub's runners (free minutes), so it works when the home runner is off.
`.github/workflows/vakrax.yml` checks out `njtek/VakraX` and runs its `scripts/daily.sh` (daily or weekly). Nothing
is published to this repo: NSE's data and the app's output go only to VakraX's R2 bucket, and the logs print no
market calls.

### Set up (once)

1. The njtek token in `APPS_TRIGGER_ORG_TOKEN` checks VakraX out: it needs Contents (Read and write, as for
   FXForecaster) on top of Actions, with VakraX in its repositories.
2. `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and `FRED_API_KEY` (njtek org secrets) are all it needs; the
   Cloudflare token needs Workers R2 Storage: Edit, which the "Edit Cloudflare Workers" template has. The Telegram
   bot token stays in VakraX: alerts go to R2's `outbox/` and the VakraX bot Worker sends them.
3. Run it once by hand: Actions > VakraX > Run workflow (mode daily).

## LiquidityLens and RBIRegHelper runners

Their daily data jobs ran on the home runner; they now run here on GitHub's runners (free minutes), so they work
when the home PC is off. `.github/workflows/liquiditylens.yml` and `rbireghelper.yml` check out the private repo
and read RBI only through the public india-open-data mirror, because RBI refuses GitHub's runners (HTTP 418). Each
has a backup run (`backup` input) that does nothing if the morning run worked, and otherwise uses the mirror's newest
copy. The LiquidityLens job keeps its forecast out of the public logs (no step summary, no artifact).

### Set up (once)

1. The njtek token in `APPS_TRIGGER_ORG_TOKEN` needs Contents read on LiquidityLens and RBIRegHelper.
2. This repo > Settings > Secrets and variables > Actions, with the same values as in each app's own secrets:
   `LIQUIDITYLENS_WRITE_DATABASE_URL` (LiquidityLens's `DATABASE_URL`, with write access; the existing
   `LIQUIDITYLENS_DATABASE_URL` stays VakraX's read-only string), `RBIREGHELPER_DATABASE_URL`,
   `RBIREGHELPER_MEGA_USER` and `RBIREGHELPER_MEGA_PASS`.
3. Run each once by hand from the Actions tab, then merge the PRs in LiquidityLens and RBIRegHelper that drop
   their own home-runner timers. One-off runs (backfills, reading RBI directly) stay manual runs there.
