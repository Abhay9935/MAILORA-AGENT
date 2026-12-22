# Mailora browser caching and 300-user retest

The target group is 300 existing users with one mailbox each. Both tests use synthetic Gmail traffic in an isolated environment. The live service was excluded from load generation.

| One visit per user | Before | After | Requests saved | Estimated daily D1 writes before → after |
|---|---:|---:|---:|---:|
| 5 minutes | 6,900 | 6,300 | 600 (8.7%) | 54,492 → 45,444 |
| 15 minutes | 18,600 | 15,300 | 3,300 (17.7%) | 72,192 → 60,444 |

Each test used 20 concurrent tasks, 20 small messages already stored per account, one new inbox message, one task creation and fast checks every 30 seconds. Both runs detected the new message for every user with zero foreground errors or deferred checks. These figures count Mailora API requests during the visit. The longer test includes 30 fast checks, eight initial reads, two task requests, a single message reload and ten periodic reads per person. The API runner models the request schedule using the same cache rules as the browser. Browser tests check behavior separately.

## Browser changes

- Type to filter mail on the loaded page in the current folder. Press Enter or the search button to search Gmail, including older messages and advanced Gmail filters. Local filtering adds no backend requests.
- The browser keeps recent query results in memory. Fast Gmail checks confirm workspace access, so a recent success can replace a timer-based session check. Focus still triggers session validation. Failed checks allow the session timer to resume.
- Gmail labels and priority settings refresh every 15 minutes while open. Creating a label refreshes the label list. Mail changes refresh the messages and activity they affect. Sync still refreshes the whole view.
- Only versioned public assets get long-lived HTTP caching. Private API responses retain no-store. The separate encrypted offline reader remains optional. Browsers supporting BroadcastChannel clear the other open tabs on a sign-out or mailbox switch.

## Daily budget

A full day's member schedule contains up to 4,224 jobs alongside 96 reserved owner slots. The scheduled sync can skip two database writes when Gmail has no changes, no import is active and no recovery or watch work is pending. It still records the sync time. Mail updates still use the write lock and recheck the cursor.

The large SQLite runs count changed rows and exclude index charges. A separate two-user local Wrangler D1 simulation measured 50 or 100 adjusted writes per visit, 23 for the first scheduled job per mailbox and 6 per later job. The forecast adds 300 first jobs and 3,924 further jobs to the visit costs. The 15-minute case leaves about 4,556 writes before Mailora's 65,000-write safety threshold. Signups, owner jobs, extra messages, busy mailboxes, imports, retries and other account traffic could use that margin. Check real Cloudflare usage before increasing the group. The local test cannot guarantee production capacity or Google approvals.

## Reproduce with Node 24

```sh
unset CLOUDFLARE_API_TOKEN
for t in 5 15; do
  ACTIVE_MINUTES=$t SLOTS=4224 node scripts/capacity.mjs 300 20
  ACTIVE_MINUTES=$t COHORT=300 SLOTS=30 node scripts/capacity.mjs 2 2 --d1
done
```

The previous figures below are historical. Use --previous to replay the previous request schedule on the current backend. This flag does not undo server optimizations.

---

# Previous measurements on Cloudflare Free

## Planning for 100 to 300 daily users

One five-minute Smart Inbox visit used 23 Mailora API requests. The initial screen used eight. Ten fast checks, two session checks, saving a task and reloading its list, and one inbox update made up the other 15. The previous version used 92 under the same visit model. These counts describe work done per visit. There is no individual daily allowance.

| People | One 5-minute visit each | One 15-minute visit each | Equal share of 70,000 |
|---:|---:|---:|---:|
| 100 | 2,300 | 6,200 | 700 |
| 300 | 6,900 | 18,600 | 233 |
| 500 | 11,500 | untested | 140 |
| 1,000 | 23,000 | untested | 70 |

All tested foreground cases completed with zero API errors or delayed fast checks after optimization. Each detected one new message per person. The old 1,000-user run deferred 5,840 of 10,000 checks. Requests for static assets are excluded. The Pages routing file sends only API calls and the Google ownership file through the Worker. Public HTML, scripts, icons and styles can use unlimited static delivery. Preview URLs may serve the same public files. The API still checks the production origin.

## Background work and limits

The Free account shares 100,000 Worker requests daily. Mailora starts deferring optional work at 70,000 metered requests, 65,000 estimated writes, 3.5 million reads or 400 MB. The app does not stop all traffic. Each metered request also writes to the daily counter. There is no automatic paid fallback. Other projects, authentication, user actions and retries consume extra capacity.

The scheduler can make up to 4,320 internal calls a day. With 96 owner slots, the test modeled 4,224 member jobs after the visits. At full speed 100 connected mailboxes get a turn about every 34 minutes and 300 about every 102 minutes. Opt-in visible browser checks still run every 30 seconds while budget permits. Each additional connected account adds work.

| People | Visit | SQLite member jobs completed | Estimated D1 writes for all jobs and visits |
|---:|---:|---:|---:|
| 100 | 5 min | 4,224 | 40,692 |
| 100 | 15 min | 4,224 | 46,592 |
| 300 | 5 min | 4,224 | 54,492 |
| 300 | 15 min | 4,224 | 72,192 |
| 500 | 5 min | 4,224 | 68,292 |
| 1,000 | 5 min | 3,000 | 102,792 |

The last column forecasts demand before deferrals. A small separate local D1 simulation using Wrangler measured 52 writes per short visit, 111 per longer visit, 25 for the first scheduled job per mailbox and 8 for each later job. We applied those costs to the large runs. This conservatively allows token refresh each round even for 100 accounts. Estimates include index costs reported by local D1 and one counter write per request or job. They exclude owner jobs, expired session cleanup, new registrations and other apps. SQLite counts row changes without index costs, so it delays work later than D1 can. At 300 users with longer visits, background jobs may slow down. Monitor real D1 writes and storage before expanding. At 500 or 1,000 daily users, full background service is unproven.

## Reproduce locally

Use Node 24 with project dependencies installed. No credentials are needed. The runner uses 20 concurrent tasks, a compressed clock, real Mailora routes, separate encrypted workspaces, 20 small cached messages each, a simulated Google service, a single new message and one task. The large runs use in-memory SQLite. Seeding is outside the daily measurements. A browser test checks unchanged and changed inbox behavior. This does not measure live edge CPU, Gmail response times, real delivery, large mailboxes or concurrent production capacity.

```sh
unset CLOUDFLARE_API_TOKEN
for n in 100 300 500 1000; do SLOTS=4224 node scripts/capacity.mjs "$n" 20; done
for n in 100 300; do ACTIVE_MINUTES=15 SLOTS=4224 node scripts/capacity.mjs "$n" 20; done
COHORT=500 SLOTS=45 node scripts/capacity.mjs 5 2 --d1
COHORT=300 ACTIVE_MINUTES=15 SLOTS=30 node scripts/capacity.mjs 2 2 --d1
```

Use --baseline only against the old API to replay the former polling schedule. The runner records foreground requests and scheduled work separately. Its meter totals are cumulative.

[Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [Pages routing](https://developers.cloudflare.com/pages/functions/routing/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
