# app-job-trigger

Starts the timed GitHub Actions data jobs of the app repos, and of the public india-open-data mirrors they read, with one token.

## Cloudflare Worker (on-time starts)

GitHub runs timed jobs hours late, so `worker/` holds a Cloudflare Worker that wakes every
5 minutes (one Cron Trigger, inside the free plan) and starts each job at its India time:

| App | Workflow | When (IST) |
|-|-|-|
| india-open-data | rbi-regs.yml | 06:20 daily |
| india-open-data | liquidity.yml | 10:35, Monday to Saturday |
| RBIRegHelper | crawl.yml | 08:50 daily, after the RBI mirror |
| FXForecaster | refresh.yml | Monday 06:00 |
| LiquidityLens | data.yml | 11:15, Monday to Saturday, after the liquidity mirror |
| VakraX | eod.yml | 19:00, Monday to Friday |
| PricePulseIndia | refresh-data.yml | CPI 16:05 and 16:35 on the 12th-15th; WPI 12:05 and 12:35 on the 14th-17th; Service PPI 12:05 and 12:35 on the 24th-27th of Feb, May, Aug, Nov. Its own check runs only on the release day. |

Change times in `worker/src/schedule.js`. Run the tests with `cd worker && npm test`.

### Set up (once)

1. Merge PricePulseIndia's release-day PR first: the Worker sends it a `release` input that
   older versions of that workflow refuse.
2. Cloudflare dashboard > Workers & Pages > Create > Import a repository > pick
   `app-job-trigger`. Set **Root directory** to `worker` and keep the deploy command
   `npx wrangler deploy`. Deploy.
3. The Worker's **Settings > Variables and Secrets** > Add > type **Secret**, name `GH_TOKEN`,
   value: the same token as this repo's `APPS_TRIGGER_TOKEN` secret (it needs Actions read and
   write on the five app repos and india-open-data). Save.
4. Check the Worker's **Settings > Trigger events** shows `*/5 * * * *`. Starts appear under
   its logs and under each app's Actions tab.
5. After a few days of on-time starts, delete the `schedule:` block in
   `.github/workflows/start-app-jobs.yml` and the apps' own `schedule:` timers, keeping
   `workflow_dispatch` so jobs can still be run by hand.

## GitHub timer (backup)

`.github/workflows/start-app-jobs.yml` still starts the jobs on GitHub's own timer until step 5.
Run it by hand from the Actions tab to start one app or all of them.
