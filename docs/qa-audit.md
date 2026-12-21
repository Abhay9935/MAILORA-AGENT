# MailOS parallel release audit

**Decision — hold production.** Local checks below cover specific scenarios on the integration branch based on `origin/work` at `5091713`. An independent reviewer must approve the AI fix, repeat the integrated checks and review staging evidence with the owner.

## Scope and evidence

The independent audit workstream reviewed the scheduler, queue and AI consent checks, Google connection and delivery guards, secondary account permissions, and PWA storage and notification boundaries. The focused change set comprises `scripts/qa-background.mjs`, `apps/api/ai.ts`, `tests/ai.test.ts` and this report. The PWA implementers own the other code reviewed here.

### AI-01 · P1 · Cloud consent boundary

A reply to an older cached message could include a sensitive subject in cloud inference even when the sensitivity filter should have kept it local. The target body was always checked. Sender and subject checks depended on the target also appearing among the newest 100 records.

The regression case in `tests/ai.test.ts` loads a synthetic message with a confidential subject and an ordinary body, adds 100 newer messages and requests a reply with cloud consent. The original code selected `cloud` in the test provider. The fix in `apps/api/ai.ts` checks all three fields directly on the selected target. The regression now requires rules-only handling and zero cloud calls for the sensitive target. A routine reply still reaches the test provider with consent. No live model received any content.

```sh
node_modules/.bin/vitest run tests/ai.test.ts --maxWorkers=1
```

All 10 tests passed after the fix, including quota handling, pause and local companion leases. Sensitive-term matching remains heuristic. Keep inference disabled until the owner verifies the provider, policy and data flow.

### Background exercise

Run from the repository root with Node 24 and the lockfile install. The harness uses the pinned Wrangler toolchain, including Miniflare and esbuild. It bundles in memory, creates a temporary local D1 database from all migrations and deletes the temporary data at exit. It generates temporary owner credentials, has no external account bindings and rejects all outgoing Worker fetches. A private test entry point calls the scheduled handler for each configured trigger and waits for accounting. A nonzero exit indicates that an assertion or setup step failed.

```sh
WRANGLER_SEND_METRICS=false node scripts/qa-background.mjs 24 100
```

Arguments are cycle count and milliseconds between triggers. Defaults are eight cycles and zero delay. Each cycle advances through five cron strings. The injected failures and recovery occur in the first four cycles.

| Scenario | Required observation |
| --- | --- |
| Owner logs out before processing | Old session rejected and no session record needed to process work |
| Emergency pause and read threshold | Non-maintenance lanes report paused or deferred and leave claims untouched |
| Companion absent and no cloud inference | Maintenance marks a stale exhausted AI job failed |
| Engine table temporarily unavailable | Engine, delivery and briefing fail visibly while other lanes remain responsive |
| Restart with persistent local D1 | Expired triage lease recovers, due workflow completes and yields one review |
| Repeated import of one message ID | Exactly one derived item survives subsequent triggers |
| Interrupted delivery | State becomes uncertain and the Worker makes no provider request |
| Scheduled summary | Daily briefing appears after recovery and accounting records every trigger |

All rows above passed in a 24-cycle run after the AI fix. The local harness recorded 120 scheduled invocations in 63,082 ms, zero outbound Worker fetch attempts, 924 application-metered writes, and a reported database size of 98,304 bytes. These counters include synthetic setup requests and exclude test-driver database operations. A previous run was interrupted by an environment disconnect and was excluded.

### Independent PWA review

- The service worker uses a generated static shell allowlist. Review of the fetch path found no runtime writes of mailbox, token, attachment or API responses. Recheck built asset lists whenever the bundler changes.
- The draft queue uses passphrase-protected browser storage and version-checked writes to a private server bucket. The review requested the same protocol header for background writes as for regular requests, guarded storage access, and protection against losing unsaved work. The revised editor includes the header and a before-unload warning. Verify these during the browser regression run, including a second tab and expired session.
- Web Push uses authenticated enrollment, encrypted device records, restricted delivery destinations and a generic notification by default. The server can keep sending after logout on an enrolled device. Require a trusted test device, check opt-out and invalid subscriptions, and verify notification privacy on a locked screen. No provider delivery was verified by this audit.

## Release gates still open

The local workload is accelerated and uses synthetic inputs. It cannot establish uninterrupted remote scheduling, provider mailbox reconciliation, Gmail delivery, cloud AI resilience, a real companion outage or free-tier compliance. A zero-network run cannot verify real provider deduplication. Before release, use an authorized staging mailbox, observe repeated remote scheduler cycles with the browser closed and owner machine off, compare provider Sent and job history, and verify recovery after service interruption and quota reset. Compare account usage to applicable limits. Require the platform installation and Web Push checks in [the platform report](pwa-platforms.md), a clean full-suite rerun, issue triage, owner approval and a separate production smoke test. No deployment was performed by the audit workstream.
