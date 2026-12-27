# Dual-backend readiness and rollback

## Decision on 27 December 2026

Keep live admissions on Cloudflare. No production migration, credential change, automatic secondary schedule or real mailbox transfer. The primary and restricted secondary both returned HTTP 200 on health checks that query their own databases. All 21 base schema definitions matched independently. The two earlier secondary test accounts were disabled. Production Pages is a direct upload project.

The saved [paced test](RESULTS.md) ran for 3,600 seconds with 750 users per process. Its exit status and both raw result records were checked again. A second wall-clock hour was unnecessary for the unchanged foreground polling scenario. The new routing protocol has separate synthetic tests. No provider load testing was performed.

## Implementation and deployment boundary

1. Keep the public entry at https://mailora-agent.pages.dev. When MAILORA_DIRECTORY is absent the primary follows its existing login flow. The private secondary uses the original encrypted capability gate. Never expose a capability in browser code.
2. For offline review, run the root build, then `node edgeone/build.mjs --candidate`. This writes a separate gated package under edgeone/dist/candidate with the shared app and API. Only named frontend assets are copied. Keep it offline until encrypted provider bindings, headers, attachments, OAuth and identity review pass. Never upload the whole repository or mix the Pages server file with static assets. The default `npm --prefix edgeone test` builds only the private package and runs local tests.
3. After authorization, verify the correct production project and D1 binding, backup availability and current deployment IDs. Review [primary-directory.sql](primary-directory.sql) against a disposable clone of the empty schema first. Apply only to the primary D1 database in a separate controlled change. It adds two tables, an expiry index and two triggers. It never changes existing workspace rows. Check sqlite_master before enabling the directory. Do not change the nine common migrations or repeat Turso initialization.
4. The primary uses the existing verified Google userinfo callback with PKCE and encrypted browser state. A stable server-side HMAC chooses a share of new users. D1 atomically reserves a subject and email, including the original workspace hashes. The first assignment wins across devices and concurrent sign-ins. Triggers block local creation for a secondary reservation even if the primary runs older code. Existing primary workspaces, invitations and suspensions take precedence. Conflicting identities stop. Do not rotate the directory key without a reviewed transition.
5. The browser receives an opaque random code in a URL fragment. The client removes it before the session request. Only a signed-out destination starts a new Google challenge. The second host verifies Google independently and sends the code, audience and subject and address hashes to the primary over authenticated HTTPS. D1 consumes only a matching unexpired code with DELETE RETURNING. It expires after five minutes. Expired rows are pruned on subsequent issuance. No Google grants, session cookies or email addresses travel in the handoff URL. Active sessions stay put. No ordinary secondary API traffic passes through the primary.
6. Secondary mailbox addition and cross-host switches remain blocked. Use separate sessions until multi-account parity is reviewed. Routing records survive workspace erasure to avoid accidental reassignment. Before launch decide how to erase or retain these personal identifiers and remove expired records when no further logins occur. Independent keys protect each provider. Google tokens and cached data use the shared encrypted storage routines. No real OAuth grant has been tested on the secondary. See [privacy and Google review](REVIEW.md).

## Configuration after review

| Scope | Variables and rules |
| --- | --- |
| Primary | Keep existing credentials. MAILORA_DIRECTORY=active requires a new independent MAILORA_ROUTING_KEY and MAILORA_PEER_KEY, each generated from at least 32 random bytes. MAILORA_SECONDARY_PERCENT allows 0, 10, 25 or 50. Default 0. Never copy the routing key to EdgeOne. |
| Both | Use exact per-host ORIGIN, unique KEY and SCHEDULE_TOKEN, separate approved Google clients, and the shared dedicated peer key for back-channel requests only. MAILORA_PAUSED=true blocks secondary handoffs. Never use a review flag as a substitute for consent. |
| Candidate only | Requires MAILORA_DIRECTORY=active, MAILORA_PUBLIC_READY=true, MAILORA_SECONDARY_ENABLED=true, reviewed SELF_SIGNUP and GOOGLE_POLICY_REVIEWED, scoped TURSO_DATABASE_URL and TURSO_AUTH_TOKEN. Reject private TEST_CONFIG and SCHEDULE_CONFIG. No admin password, cloud AI binding or payment integration. Provider-encrypted secret injection is a prerequisite. Never paste plaintext into standard retrievable Makers environment settings. |
| Scheduler | Use the existing mailora-agent-scheduler only. Set SECONDARY_SCHEDULE_TOKEN to the separate secondary scheduler credential via encrypted storage. MAILORA_SECONDARY_CRON=true must be reviewed on both the scheduler and receiver. Do not enable this with the temporary test credential. |

The existing scheduler processes the primary independently. Optional secondary requests use one to three slots per minute, a UTC minute header, durable unique claims and per-isolate exponential backoff. A late minute is rejected. Keep ambiguous sends for reconciliation before retrying. The shared mailbox lease and job state remain authoritative. No timer mirrors data. At three slots per minute, a full sweep of 750 continuously due mailboxes needs at least 250 minutes, longer with budget throttling. Foreground checks are distinct. Background freshness for 750 mailboxes has not been demonstrated.

The primary login and optional scheduler read MAILORA_PRIMARY_USAGE and MAILORA_SECONDARY_USAGE as JSON snapshots. Supply current official counters, never sample or estimated values. Both need at in Unix milliseconds, requests, reads, writes, bytes and optional reserve between 0.1 and 0.9 (default 0.2). Primary additionally needs accountBytes and cpuPerRequestMs. Secondary needs cpuMs. Use the applicable provider periods. Missing, invalid, over-budget or hour-old snapshots block new secondary admissions and optional secondary cron. This is a safety gate, not an automatic collector or billing guarantee. No continuous authenticated counter feed has been verified. Existing sessions still use the application's daily safeguards.

[Workers](https://developers.cloudflare.com/workers/platform/limits/) allows 100,000 daily requests and 10 ms CPU per HTTP request. [D1](https://developers.cloudflare.com/d1/platform/pricing/) allows 5 million reads and 100,000 writes per day, 5 GB total and [500 MB per free database](https://developers.cloudflare.com/d1/platform/limits/). The current mailos snapshot showed 171,046 reads and 2,955 writes in a rolling 24 hours and 14,258,176 bytes. This is one database, not the whole account or the exact reset window.

[Makers Free](https://pages.edgeone.ai/document/limits-and-quotas) includes 3 million invocations and 3 million CPU ms per monthly cycle. [Edge Functions](https://pages.edgeone.ai/document/edge-functions) caps requests at 1 MB, code at 5 MB and CPU at 200 ms per call. [Turso Free](https://turso.tech/pricing) includes 500 million reads and 10 million writes monthly with 5 GB storage. Secondary logical size was 253,952 bytes. Its internal daily counters showed 13 requests and two runs before the final smoke check. These omit provider costs. Confirm current account-wide balances, overage settings, outbound limits and testing policy before any live scaling. Keep payment methods absent.

## Synthetic capacity investigation

Run `node scripts/edgeone/compare.mjs --100 --libsql-local` with each listed size. Each compressed scenario runs 120 rounds, half on local SQLite and half on local libSQL. Synthetic users start with sessions. Mock mail arrives at minute 50. The shared handler exercises reads, tasks and mailbox checks. The separate OAuth tests use mocked providers. Real remote latency, Gmail delivery, OS notifications and an installed Mac PWA are outside these measurements.

| Users | Foreground calls | Stored mock arrivals | Deferred checks | P95 ms primary / secondary | Adjusted writes primary / secondary |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 5,474 | 100 | 0 | 65.6 / 72.6 | 4,069 / 3,860 |
| 300 | 16,806 | 300 | 0 | 174.5 / 193.6 | 10,735 / 10,526 |
| 500 | 28,602 | 500 | 0 | 295.6 / 323.8 | 17,553 / 17,364 |
| 1,000 | 58,220 | 1,000 | 0 | 582.4 / 639.9 | 34,738 / 34,581 |
| 1,500 | 87,822 | 1,500 | 0 | 893.6 / 987.1 | 51,931 / 51,801 |
| 2,000 | 117,396 | 2,000 | 4,115 | 1,224.4 / 1,369.9 | 67,108 / 67,007 |

All runs reported zero API errors. At 1,500 users the 1,496 observed foreground change signals arrived within 30 simulated seconds. Four stored arrivals had no corresponding foreground signal. This is not an OS notification measurement. The model averages 58.55 foreground calls and 69.15 adjusted writes per user. The 20–25 request target remains unmet. Keep adaptive polling, batching, coordination and incremental sync. Network failures now back off to five minutes. Successful quiet polling is unchanged to protect notification reliability. The write-budget estimate of 87,900 daily calls assumes an even split and 20% reserve. At 100/0 the equivalent primary budget is roughly 44,000. Existing activity and provider costs reduce both estimates.

## Stage gates and recovery

Keep admissions at 0 until explicit approval. Review actual Google project, authorized domains, redirects, verification, policy, native secret storage, token renewal, account deletion, larger attachments, full device flows, reliable quota collection and real provider latency first. No automated promotion. After approval proceed 10, 25, then 50 only after each stage shows correct workspace ownership, acceptable latency, no duplicates and adequate reserve. Never use the model as provider load-test permission.

A failed readiness probe suppresses new secondary assignments and backs off for up to five minutes per isolate. A recovered probe restores the configured share. A returning secondary identity waits for its own host. A directory outage can block new sign-ins even when existing sessions work. No cross-provider replication or transparent failover. On any isolation issue or unexplained error, immediately set the percentage to 0, set MAILORA_PAUSED=true, disable secondary cron and stop progression. A percentage of 0 alone leaves previous assignments intact. Preserve the directory, guard triggers, keys, both databases and existing sessions. Roll back the affected artifact to its recorded good release only if compatible with existing assignments. Never bootstrap or redirect secondary users to an empty primary workspace. Reconcile unresolved jobs and recheck both health endpoints before restoring service.

## Release evidence

The updated restricted EdgeOne test package passed the seven private GET checks. Database health returned 200, anonymous health and foreign origin returned 403, missing workspace credentials returned 401, and signup, callback and subscription routes returned 404. An authorized scheduler call returned 204. The primary health check still returned 200. The public candidate, primary changes and scheduler changes were not deployed.

Passed locally with 184 application tests, 33 Chromium browser tests, 16 secondary checks and three comparison checks. Four Python checks passed and two were skipped for missing external tools. The frontend, Pages worker and offline EdgeOne candidate built. Worker and scheduler dry runs passed with separate asset directories. Browser tests used isolated local data and mocks. This does not certify every feature against both hosted providers.
