# MailOS architecture plan
A single-owner Cloudflare Worker serves a React SPA and same-origin Hono API. D1 holds encrypted mailbox data and durable jobs. Gmail sync feeds classification, policy, review and audited execution. Cron drives scheduled work independently of browsers. Optional outbound-only Python companion runs Ollama. Default to Assisted mode and no cloud inference.

## Runtime and persistence

The static Vite client sends same-origin JSON to /api. Hono validates the owner session and origin on writes. The Google callback also binds authorization to one browser. Companion endpoints have a separate device credential. No model output is parsed as an executable action.

1. Google history or an initial bounded sync updates the message cache. An expired history cursor restarts a bounded import.
2. Five cron triggers each run every 15 minutes at staggered offsets. It checks the daily meter and pause flag, then syncs and runs a bounded engine pass. Leases and unique keys protect duplicate processing. Cron maintains expiration and heartbeat data even during pauses.
3. The planner evaluates literal rules and risk signals. Only permitted private task actions proceed automatically. Explicit owner sends use an encrypted outbox. Uncertain delivery requires manual Sent verification.
4. Assistant questions retrieve a bounded evidence set and saved preferences. The owner selects excerpts, a paired local device, or consent-gated inference. Pairing uses outbound polling. Memory edits clear queued and saved AI jobs.
5. TanStack Query refreshes views. Command Center counts use recent windows. Local calendar presentation and dashboard priority reminders have separate time zone preferences.

## D1 schema

See database/migrations for exact indexes and fields. One database and key belong to one owner.

| Table | Responsibility |
| --- | --- |
| records | Bucket and id primary key. AES-GCM value bound to both identifiers, timestamp for ordering. Includes sessions, preferences, mail, grant, jobs' sensitive fields, timers and audit events. |
| attempts | Hashed client address and login throttle window |
| engine_jobs | Job identity, owner, state, priority, due time, attempts and lease |
| ai_device | One pairing slot with hashed credentials and device heartbeat |
| ai_job | Encrypted questions, evidence and replies with claim metadata |
| ai_budget | Daily inference reservations |
| google_cache | Gmail fetch timestamps used for cleanup, maintained by D1 triggers |
| usage_daily | Observed API requests, scheduled passes, D1 reads, writes and last measured size |

## HTTP API

Only the health and session probes, login and independently authenticated device endpoints work without an owner session. POST requests from the app require the configured Origin and JSON. Errors return an error field. All endpoint names below use the /api prefix.

| Path | Method and payload |
| --- | --- |
| health, session | GET for DB reachability and authenticated state respectively |
| login, logout | POST password or an empty object respectively. Login sets an HTTP-only cookie for 12 hours. |
| settings | GET or POST a subset of paused, cloudAI, mode, dailyAI, hourlySends and reviewCategories |
| status, audit | GET recent scheduler and resource status or the last 100 audit entries |
| memory | GET recent preferences. POST text to add, id and text to edit, id alone to delete. |
| erase | POST confirm equal to ERASE after pausing and disconnecting. Invalidates all sessions. |
| ai | GET device and inference status and recent questions |
| ai/ask | POST question, mode and optional consent. Modes are rules, local, hybrid and cloud. |
| ai/pair, ai/revoke, ai/clear | POST an empty object for pairing code, device revocation or clearing jobs |
| companion/pair, companion/claim, companion/result | POST pairing code, then bearer-authenticated requests for work and answers. See local-companion/mailos.py. |

[Google endpoints](docs/google.md) · [Outbox and workflows](docs/engine.md) · [Mail preferences](docs/mail.md) · [Modes](docs/modes.md) · [Inference](docs/ai.md)

## Extended owner APIs

GET and POST /api/people manage contact preferences. The graph derives edges from cached messages. GET and POST /api/subscriptions use exact mailbox rules for promotions. GET and POST /api/brief manage the daily local-time snapshot. GET /api/brief/now computes a current report. GET /api/status includes the last result per scheduled service. Separate cron triggers isolate sync, task processing, outbox, follow-ups and housekeeping.

[Secondary accounts](docs/accounts.md) · [Research connectors](docs/connectors.md) · [Follow-up policies and quotes](docs/journeys.md)

## Device and offline clients

The [versioned app shell](docs/pwa-shell.md) caches only public build assets. Device storage is independently encrypted and unlocked. Use Device to opt in online with a separate passphrase of at least 12 characters. Reopen the app, unlock and sign in for sync. Each save queues a revision. A workspace conflict stops the queue. Keep a private copy before removing device data. Restore imports missing IDs from the last 20 server drafts. Existing local drafts are never automatically replaced. Drafts are plain text, stay unsent and do not enter Gmail. Removal from one device leaves synced copies on the server until workspace erasure. Erase or clear storage on other devices separately.

Authenticated JSON writes require the configured origin. Web requests include X-MailOS-Protocol from apps/protocol.ts. The API returns 426 for an incompatible declared version. Legacy clients without the header continue to work. Coordinate incompatible changes before rollout and keep the previous API available while older tabs finish.

| Owner endpoint | Request and response |
|---|---|
| POST /api/offline/enable | Empty object yields the current workspace UUID. Erasure invalidates it. |
| GET /api/offline/drafts | Latest 20 unsent drafts decrypted for the authenticated owner |
| POST /api/offline/drafts | Supply workspace, base (previous revision or null) and draft (UUID id, UUID revision, to, subject and body). Repeating an identical revision is safe. Stale writes return 409. |
| /api/push | [Enrollment, recovery, privacy, scheduling and limits](docs/push.md) |

The scheduled Worker checks authorized notification categories after the journeys lane. Browser availability affects local draft synchronization only. The optional companion remains separate.
