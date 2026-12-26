# Mailora · 300 users for one hour

## Device processing and grouped reads

This comparison uses 300 simultaneous synthetic sessions for 60 simulated minutes. Each account starts with 20 short cached messages and receives one new message and one task. The main comparison runs the scheduler after the foreground workload. The second workload runs it during the hour.

| Workload | Foreground requests | Gmail checks | Cache reuses | Missing messages | API errors | Deferred checks |
|---|---:|---:|---:|---:|---:|---:|
| Separate reads | 18,600 | 10,200 | 2,400 | 0 of 300 | 0 | 0 |
| Grouped reads | 14,700 | 10,200 | 2,400 | 0 of 300 | 0 | 0 |
| Grouped reads, three messages and three tasks per person, with scheduler | 21,046 | 12,592 | 2,330 | 0 of 900 | 0 | 0 |

Grouping saved 13 calls per person, or 21% of the original 62. The busier run also made 151 scheduler calls. The storage check counts messages saved in each workspace. It cannot verify notification delivery. Gmail polling intervals stayed the same.

The browser requests settings and Google status together. Once connected, the inbox groups tasks, snoozes and priority preferences. Active queries due together share an authenticated request. Each retains its own cache key. Grouping saves network calls and repeated authentication work. Individual reads still use the database.

For device AI, a fresh in-memory inbox can supply the messages for local ranking. The server confirms the current message IDs and pause state. An incomplete match can cost an extra request before falling back to the original retrieval path. An explicit Gmail search uses the original path directly. The simulation measures inbox traffic and task creation. It does not measure AI use, battery drain, the fraction of computation performed locally or real Cloudflare throughput.

Run from the project root with Node 24.

```sh
ACTIVE_MINUTES=60 node scripts/capacity.mjs 300 300 --unbatched --verify-mail
ACTIVE_MINUTES=60 node scripts/capacity.mjs 300 300 --verify-mail
ACTIVE_MINUTES=60 NEW_MAIL=3 TASKS=3 node scripts/capacity.mjs 300 300 --scheduler --verify-mail
```

## Earlier measurements before grouped reads

Both local runs completed 60 simulated minutes with 300 accounts starting together. Each user had one connected mailbox, 20 small cached messages and faster checks enabled. Gmail and the clock were simulated. The load generator ran Mailora's API and scheduler with SQLite. It sent no load to production or real inboxes.

| Per account during the hour | Browser requests | Gmail checks | Scheduler calls | API errors | Checks deferred by the budget |
|---|---:|---:|---:|---:|---:|
| Before changes, one new message and one task | 57,600 | 36,000 attempted | Excluded | 0 | 12,300 |
| One new message and one task | 22,200 | 10,200 | 146 | 0 | 0 |
| Three new messages and three tasks | 28,476 | 12,592 | 138 | 0 | 0 |

In the busier test the database contained all 900 expected new messages. Browser checks detected 898 changes. Scheduled sync also ran during the test. The check verifies storage, not delivery of phone notifications. The light case saved 61.5% of browser requests. The 95th percentile local API response time was 2.38 seconds in the light case and 2.86 seconds in the busier case. Live network and server response times may differ.

## What one request means

One request is one call from the browser to the server. Checking for mail costs one request even when no mail arrives. The lighter test used 74 requests per user during the hour, about one every 49 seconds. The busier test averaged 95 per user, about one every 38 seconds. Multiple requests can happen at once. There is no fixed per-second allowance for each person.

## Changes and trade-offs

Visible inboxes begin with checks every 30 seconds. After five checks without changes they wait two minutes between checks. A change restores the fast interval. Errors also trigger a longer wait. Manual Sync remains available. Some settings and task lists refresh every 15 minutes if left open. The active inbox list refreshes on detected changes and has a five-minute fallback.

The scheduler starts with up to three mailboxes per minute. It drops to two after 12,000 metered requests or 32,000 adjusted writes, and one at 48,000 adjusted writes. Mailora's existing safety thresholds still apply. This protects people using the app but can delay scheduled work for closed browsers by several hours with 300 connected mailboxes.

## Free plan limits

Cloudflare Workers Free allows 100,000 requests daily per account. D1 Free allows 100,000 rows written and 5 million rows read daily. Mailora starts deferring optional work at 70,000 metered requests, 65,000 adjusted writes, 3.5 million reads or 400 MB. Other apps on the same account share provider limits.

SQLite excludes index costs. In separate two-user Wrangler D1 samples, the foreground workloads measured 130 and 185 adjusted writes per person. That suggests 39,000 and 55,500 foreground writes for 300 users, before scheduler work. The heavier case leaves little room for more activity. Background work can slow or pause later in the day. The light SQLite run also advanced the scheduler through the rest of the day. This is not a live D1 quota measurement.

The load test used a compressed clock, synthetic existing sessions and a small inbox. It excludes real sign-in bursts, large imports, attachments, external service latency, heavy sending, other account traffic and production CPU limits. A real hour at production scale remains unverified. Google OAuth approval is separate.

## Repeat locally with Node 24

```sh
unset CLOUDFLARE_API_TOKEN
ACTIVE_MINUTES=60 node scripts/capacity.mjs 300 300 --scheduler --day
ACTIVE_MINUTES=60 NEW_MAIL=3 TASKS=3 node scripts/capacity.mjs 300 300 --scheduler --verify-mail
ACTIVE_MINUTES=60 SLOTS=30 COHORT=300 node scripts/capacity.mjs 2 2 --d1
ACTIVE_MINUTES=60 NEW_MAIL=3 TASKS=3 SLOTS=2 COHORT=300 node scripts/capacity.mjs 2 2 --d1 --verify-mail
```

[Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
