# Phase 7 · local capacity evidence

**Release gate remains open.** This checkout supports one owner per deployment. A successful local burst cannot establish a safe number of independent public users. This exercise covers only the previous single-owner Worker. The later Mac source in main at 70bc36a has its own multi-workspace Pages harness and requires separate testing.

## Reproduce in isolation

From a lockfile install with Node 24, run the following from the repository root.

```sh
WRANGLER_SEND_METRICS=false node scripts/qa-load.mjs
WRANGLER_SEND_METRICS=false node scripts/qa-load.mjs --cold
```

The script builds the actual Worker and runs migrations on temporary local D1 through [the scheduler harness](../scripts/qa-background-runtime.mjs). It creates synthetic sessions, a disposable key, an owner on a reserved domain, 150 encrypted historical messages and 150 completed triage jobs. All outgoing Worker calls terminate at an in-process provider fixture. The test rejects unexpected operations. It never sends email, calls Gmail, uses production data or enables a service.

The run used Linux, Node 24.22.3 and a shared four-core CPU allocation. HTTP durations include local queuing, the Worker and response decoding. Usage accounting runs asynchronously and is checked separately. The script prints one JSON record per result and exits unsuccessfully on a failed assertion, request error or accounting mismatch. Elapsed times vary significantly with other jobs on the host.

## Measurements

Each burst submitted a single request per distinct owner session together through Miniflare. The requests sample evenly spaced positions in the corresponding activity trace. Clients share one mailbox, cache and audit log. Burst sizes are simultaneous submissions and the local runtime queues requests internally. Each row gives the measured count and latency for that burst only. The two profiles together produced 4,260 burst responses.

| Profile | Clients | Requests | Reads | Writes¹ | Median ms | p95 ms | Error rate |
|---|---:|---:|---:|---:|---:|---:|---:|
| Light | 10 | 10 | 47 | 10 | 168.5 | 216.7 | 0% |
| Light | 50 | 50 | 998 | 50 | 1,785.6 | 2,189.0 | 0% |
| Light | 100 | 100 | 1,861 | 109 | 2,590.3 | 3,446.0 | 0% |
| Light | 200 | 200 | 4,350 | 218 | 3,503.3 | 6,674.8 | 0% |
| Light | 300 | 300 | 6,269 | 336 | 5,074.2 | 10,657.4 | 0% |
| Light | 500 | 500 | 10,578 | 554 | 8,355.1 | 12,872.8 | 0% |
| Light | 1,000 | 1,000 | 21,766 | 1,108 | 31,223.2 | 47,541.2 | 0% |
| Heavy | 10 | 10 | 42 | 10 | 200.5 | 200.9 | 0% |
| Heavy | 50 | 50 | 1,186 | 68 | 1,687.0 | 2,474.4 | 0% |
| Heavy | 100 | 100 | 2,370 | 142 | 4,145.0 | 4,935.4 | 0% |
| Heavy | 200 | 200 | 4,484 | 290 | 4,264.6 | 7,469.3 | 0% |
| Heavy | 300 | 300 | 6,200 | 414 | 6,758.2 | 10,902.9 | 0% |
| Heavy | 500 | 500 | 11,292 | 692 | 6,809.8 | 15,766.0 | 0% |
| Heavy | 1,000 | 1,000 | 22,904 | 1,408 | 23,462.2 | 52,241.3 | 0% |

¹ Reads and writes are local D1 rows from Worker usage counters. Writes include one estimated usage upsert for each request and scheduled invocation, as in the application guard. Reads exclude the meter itself. Setup, assertions and driver queries are excluded.

The driver also replayed two complete single-client Smart Inbox traces for 60 virtual minutes each. No wall-clock sleeps simulated user think time. One visible, recently active tab runs the app’s 30/60/120-second heartbeat with a reset every 15 minutes. The trace assumes sync revisions align with 15-minute view refreshes. It includes settings, Google status, cached messages, engine, snoozes, labels and pins. Labels load at quarter hours and pins on initial load and revision refresh. Each bulk change uses a distinct pair of IDs. List refresh assumes no thread or older cache page remains active. Real focus changes, delayed revisions, other tabs, other screens, reauthentication and interrupted connections can add traffic.

| Activity in an hour | Requests | Reads | Writes¹ | Median ms | p95 ms | Error rate |
|---|---:|---:|---:|---:|---:|---:|
| Light · six threads, two searches, one bulk change | 86 | 1,774 | 101 | 43.5 | 200.9 | 0% |
| Heavy · 20 threads, six searches, four bulk changes and four draft saves | 118 | 2,320 | 166 | 25.1 | 97.2 | 0% |

Search returns two stable results, with a cold metadata refresh during the light trace. The heavy trace reuses warm results. Distinct new searches, longer result sets, large messages or additional autosaves can cost more. A separate accelerated hour of 20 scheduled handlers made four history checks and stored three new synthetic messages in this single inbox. It used 2,639 reads and 276 estimated writes. The run intercepted 1,592 provider requests with zero unexpected operations and took 258.1 seconds after local setup.

## Modeled totals for one hour

These are arithmetic projections of each measured single-client trace. Responses, latency and error rates for an hour with multiple independent users remain unmeasured. Other site traffic and the shared scheduled work are excluded from this table.

| Clients | Light requests | Reads | Writes¹ | Heavy requests | Reads | Writes¹ |
|---:|---:|---:|---:|---:|---:|---:|
| 10 | 860 | 17,740 | 1,010 | 1,180 | 23,200 | 1,660 |
| 50 | 4,300 | 88,700 | 5,050 | 5,900 | 116,000 | 8,300 |
| 100 | 8,600 | 177,400 | 10,100 | 11,800 | 232,000 | 16,600 |
| 200 | 17,200 | 354,800 | 20,200 | 23,600 | 464,000 | 33,200 |
| 300 | 25,800 | 532,200 | 30,300 | 35,400 | 696,000 | 49,800 |
| 500 | 43,000 | 887,000 | 50,500 | 59,000 | 1,160,000 | 83,000 |
| 1,000 | 86,000 | 1,774,000 | 101,000 | 118,000 | 2,320,000 | 166,000 |

## Budget sensitivity

The scheduler defers selected work at 70,000 API requests, 3,500,000 rows read, 65,000 estimated rows written or 400 MB. These safeguards do not cap manual use. The provisional free scenario assumes 100,000 requests, 5 million reads and 100,000 writes daily. The official [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) returned HTTP 403 from this environment. Verify actual account limits and other services’ consumption before relying on any estimate.

Both scenarios reserve 24 times the observed scheduled cost in this one workspace and the provisional scenario also reserves 480 invocations against its request allowance. The table shows the number of one-hour traces that fit strictly below all three daily counters, then the modeled balance after 300 such traces. Negative values indicate an overrun. These are estimates for a fresh day with no other traffic.

| Scenario | Profile | Client-hours/day | Requests left | Reads left | Writes left |
|---|---|---:|---:|---:|---:|
| Application | Light | 577 | 44,200 | 2,904,464 | 28,076 |
| Application | Heavy | 351 | 34,600 | 2,740,664 | 8,576 |
| Provisional free | Light | 924 | 73,720 | 4,404,464 | 63,076 |
| Provisional free | Heavy | 562 | 64,120 | 4,240,664 | 43,576 |

**D1 writes bind first.** A less favorable run with --cold staggered revision signals by 30 seconds and returned two uncached historical messages per search. The light trace then needed 100 calls, 2,728 reads and 141 estimated writes. Heavy needed 132 calls, 3,292 reads and 276 estimated writes, exceeding the application threshold by 24,424 writes across 300 client-hours after the scheduled reserve.

Before the 15-minute fallback, narrower label refresh and in-place cache updates, the five-minute trace used 133 calls, 4,528 reads and 164 writes for light usage, and 186 calls, 5,664 reads and 266 writes for heavy. The prior 14 bursts completed without request errors. The new 15-minute fallback can delay detecting older changes that do not advance revision timestamps. Every session heartbeat and mailbox query updates usage. Repeated identical searches now skip cache rewrites when backfill freshness permits. Measure the real mix before changing thresholds. Keep a spending buffer, monitor day rollover and pause nonessential work as the budget fills. Never enable Pub/Sub or paid overages to compensate automatically.

The projections do not include storage growth, independent per-user sync and job queues, mobile reconnect storms, companion traffic, AI usage, provider quotas or Cloudflare CPU time. A continuously idle companion alone adds about 2,880 claim calls per day at a 30-second interval. Test the correct multi-user source in an isolated environment with distinct accounts, one hour of sustained client activity, actual backoff, privacy checks and metering before making a capacity commitment. Keep load away from public production and real Gmail accounts.
