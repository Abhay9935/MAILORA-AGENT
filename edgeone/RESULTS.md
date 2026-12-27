# MAILORA secondary checks on 27 December 2026

Implementation 6216b9c. [Commands and deployment](README.md) and [rollout conditions](REVIEW.md).

## One full hour on the Mac

The paced run completed with exit status zero after 3,600 seconds. Each process simulated 750 users in synchronized rounds. The local handler exercises shared application logic with mocked Gmail. It bypasses the private EdgeOne gate and network transport. Some routes in this scenario are deliberately unavailable on the private deployment.

| Measurement | Local SQLite | Local libSQL |
| --- | ---: | ---: |
| Foreground requests succeeded | 43,911 | 43,911 |
| API failures | 0 | 0 |
| Scheduler calls | 120 | 120 |
| Foreground sync checks | 27,742 | 27,742 |
| Deferred checks | 0 | 0 |
| Mock arrivals stored | 750 | 750 |
| Mean foreground latency in ms | 383.66 | 442.84 |
| P95 foreground latency in ms | 900.07 | 986.11 |
| Process CPU seconds including harness | 30.37 | 34.43 |
| SQL statements | 437,530 | 437,530 |
| Rows returned | 420,601 | 420,601 |
| Application read estimate | 762,453 | 762,453 |
| Reported local row changes | 51,931 | 51,801 |
| Final database bytes including seed | 76,980,224 | 76,984,320 |

The separate compressed run took 19.86 seconds with the same request, error, deferral and arrival counts. Local read estimates include reservations. Neither read estimates nor returned rows measure billable scans. RETURNING and index costs can change the write count.

## Small live checks only

The new Mumbai database matched all 21 schema objects and passed trigger and rollback checks. The private API verified two distinct synthetic sessions, rejected a mismatched workspace and invalidated logged-out sessions. Both synthetic accounts were disabled. Early runtime, login and scheduler errors were corrected during deployment. A scheduler run persisted despite a 503, so the operator checked state before continuing. Subsequent authorized calls returned 204 including one with work due. Unauthenticated scheduling returned 403. No timer is enabled.

On the final release seven GET checks met expectations, averaging 436 ms with nearest-rank P95 of 839 ms. The authenticated health query returned 200. Anonymous health and foreign origin returned 403. Missing session returned 401. Sign-in, OAuth callback and subscriptions returned 404. These mixed positive and negative checks cannot predict production latency. No live load test was run.

## Planning limits

At the measured mix, 43,911 requests used at most 51,931 adjusted writes per side. Scaling to the application's 65,000 daily write guard gives about 109,900 combined foreground requests with a perfect split. Reserving 20% gives about 87,900 per day before other workloads. This is an illustrative write budget only. The 100,000 target leaves under 10% headroom on that guard. Existing primary activity, continued polling, edge claims, remote database costs and uneven traffic reduce headroom.

[Free EdgeOne limits](https://pages.edgeone.ai/document/limits-and-quotas) imply at most 1.94 ms mean billed CPU per secondary request at 50,000 daily over 31 days before background work. [Turso pricing](https://turso.tech/pricing) includes 500 million reads, 10 million writes and 5 GB storage. An early Turso snapshot showed 137 reads, 58 writes and 139.26 KB before further checks. Exact remaining quotas, outbound fetch ceiling, provider CPU usage and live concurrency are unverified. No production capacity claim or rollout approval follows from this test.

## Automated checks

184 application tests, 33 browser tests, 10 secondary tests and three existing comparison checks passed. Type checking, production build and Worker dry run passed. Four Python checks passed and two were skipped for missing PDF and OCR utilities.
