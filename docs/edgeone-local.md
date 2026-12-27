# Mailora capacity with a second backend

This historical simulation predates the [isolated pilot](../edgeone/README.md). It measures local behavior only.

## Decision

Keep the current deployment. Forwarding to Cloudflare saves zero origin calls. An independent service would need its own secure account, storage, scheduling and Gmail integration. The simulation uses a second local Mailora process with SQLite in place of that service. It does not establish that EdgeOne can run this code or replace Cloudflare D1.

## How to repeat

With Node 24 and the repository dependencies installed, run `node scripts/edgeone/compare.mjs` from the repository root. The driver starts the Mailora capacity harness and synchronizes its two processes at 30-second simulated intervals. The handler uses the EdgeOne onRequest calling convention and rejects non-fixture origins. It runs inside Node without the provider runtime, credentials or a deployed endpoint.

Each simulated user starts with 20 test messages, creates one task and receives one message over a compressed hour. The simulation checks message storage, not browser notification delivery. The scheduler runs once per mailbox after the foreground hour. All API counts below exclude those scheduled runs. No real Gmail data is involved.

| Local routing model | Primary API calls | Second service calls | Messages stored | API errors |
|---|---:|---:|---:|---:|
| Half the users go through a relay | 14,700 | 7,350 forwarded | 300 of 300 | 0 |
| Separate databases for two groups of 150 | 7,350 | 7,350 independent | 300 of 300 | 0 |

Each group made 5,100 Gmail checks, 750 grouped reads, 750 message reads, 300 label requests, 300 task operations and 150 session requests. A relay counts the same user action at both services. This was a model of account routing, not a test of a global load balancer.

## Later-day check

A single 150-user test database started with counters equivalent to four previous split hours, including one scheduler pass per hour. This set the initial adjusted write count to 59,400. During a fifth simulated hour, Mailora passed its 65,000 safeguard. The harness counted 3,600 deferred checks and scheduled jobs combined. Foreground requests rose from 7,350 to 8,250 as inbox reads increased. The cumulative request count was 37,650. All 150 synthetic messages arrived at the start of the hour, before deferrals, so this does not demonstrate timely delivery later in the hour.

## Daily limits

At 200,000 user requests per day with a 50/50 split, each backend would need 100,000 daily requests. That would use the entire Cloudflare account request allowance, leaving no room for other projects or additional calls. Mailora begins deferring optional work at 70,000 requests or 65,000 adjusted writes, whichever comes first, among other safeguards. One local group used 13,650 adjusted writes for 7,350 foreground requests before scheduling. Extrapolating the same mix to 100,000 requests gives about 185,714 adjusted writes on the primary alone. This estimate uses the app's counter. Real D1 billing also depends on index writes.

EdgeOne Makers Free includes 3 million Edge Function invocations and 3 million milliseconds of CPU time per monthly cycle. At 100,000 per day a 30-day cycle would use all invocations, requiring at most 1 ms average CPU per invocation. A 31-day cycle would need 3.1 million invocations. Local tests cannot measure provider CPU billing, network latency or production uptime.

## References

- [EdgeOne plan comparison](https://pages.edgeone.ai/document/billing-plan-comparison)
- [EdgeOne quota cycle](https://pages.edgeone.ai/document/billing-free-plan)
- [Cloudflare Pages Functions and Workers quota](https://developers.cloudflare.com/pages/functions/pricing/)
- [Cloudflare D1 limits](https://developers.cloudflare.com/d1/platform/pricing/)
- Mailora safeguards in `apps/api/budget.ts`

## Checking for delayed mail

The following commands run from the repository root with Node 24. All mail, users, sessions and databases are fixtures. These tests make no provider calls.

| Command | What it checks |
|---|---|
| `node --test scripts/edgeone/checks.mjs` | Routing restrictions, counter grouping, day boundaries and write errors |
| `node scripts/edgeone/compare.mjs --real-hour` | 300 simulated users in two groups, 120 synchronized rounds over 60 minutes of wall time |
| `node scripts/edgeone/compare.mjs --five-hours` | The same groups over five compressed hours, with continuous state |
| `node scripts/edgeone/compare.mjs --measured-local` | One 150-user group over five compressed hours, counting grouped writes |

Each user gets a synthetic message at minute 50 of each hour. The scheduler endpoint runs throughout these tests. Each hourly audit checks for the specific new message in each user's local inbox. A missing message means it had not synced by the cutoff. The test cannot establish whether it arrived later. Browser notifications and actual Gmail response times are outside this test.

### Five continuous hours

Each group of 150 made 40,990 foreground requests and 576 scheduler calls. Each stored all 150 messages in hours one through four and zero of 150 in hour five. Each group deferred 3,759 foreground checks and returned zero API errors. The failure matches the separate test with four hours of preloaded counters.

| Five-hour result for 150 users | SQLite row changes | Messages stored by the end | Deferred checks |
|---|---:|---:|---:|
| Standard accounting | 71,197 | 600 / 750 | 3,759 |
| Grouped updates with standard accounting | 34,801 | 600 / 750 | 3,759 |
| Grouped updates with measured accounting | 36,998 | 750 / 750 | 0 |

The experimental writer combines pending daily counter increments within one Node process. It flushes before a usage read and propagates write failures to all callers. The number of updates grouped depends on timing. The standard safeguard counts a counter write for every request and scheduled run even when several share one update.

The measured experiment offsets that estimate by one for each duplicate counter update saved after a successful group write. Only the in-memory simulation changes its comparison threshold. It verifies that the resulting count matches the SQLite changes and that the effective limit stays at 65,000. It made 40,810 foreground requests and 576 scheduler calls. This single group still could not sustain 100,000 daily calls at the same write rate.

Keep this experiment out of production. Separate serverless requests can run on different machines, and sharing pending promises across requests can lose accounting data. A production design needs durable coordination, retry handling and measurements of actual billed writes, including indexes. The experiment keeps all deployed safeguards unchanged.

[Cloudflare Workers account limits](https://developers.cloudflare.com/workers/platform/limits/) apply across projects. Even if each provider handled an independent half and each request needed a single invocation, a 31-day EdgeOne cycle would average at most 96,774 whole invocations per day. Cloudflare's 100,000 plus that average falls short of 200,000 before scheduler traffic or CPU costs.

### One wall-clock hour

The paced test finished in 3,600 seconds. Across both groups it recorded 16,806 foreground calls, 360 scheduler calls, zero errors and zero deferred checks. All 300 synthetic messages were stored by the end of the hour. With identical foreground traffic and scheduler counts, the first process made 15,979 SQLite row changes and the second made 7,739 with grouped counters, a 51.6% reduction. The grouping saved database work while leaving request totals unchanged.

## Production API comparison after migration 0009

The earlier numbers above describe the original local prototype. For this comparison both versions used one database and no local counter grouping. The clock was compressed. Run from the repository root with Node 24.

```sh
ACTIVE_MINUTES=60 node scripts/capacity.mjs 300 300 --scheduler --late-mail
ACTIVE_MINUTES=300 TASKS=5 NEW_MAIL=5 node scripts/capacity.mjs 150 150 --scheduler --late-mail
```

| One simulated hour with 300 users | Commit 787978f | Updated API |
|---|---:|---:|
| Foreground requests | 17,261 | 17,261 |
| Scheduler calls | 160 | 160 |
| SQLite row changes | 31,469 | 20,973 |
| Budgeted reads | 165,060 | 299,380 |
| Messages stored | 300 | 300 |
| Deferred checks | 0 | 0 |

The update saved 10,496 row changes (33.4%). It charges an allowance for reads on successful checks, so budgeted reads increased even though the harness returned the same number of rows. The five-hour run stored 750 of 750 messages with 52,881 row changes and no deferred checks. These are local SQLite counts. D1 charges may include extra rows for indexes and query execution.
