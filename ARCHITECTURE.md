# MailOS architecture plan
The [Mailora Pages project](docs/testers.md) serves a React SPA and same-origin Hono API. D1 holds encrypted mailbox data and durable jobs. Gmail sync feeds classification, policy, review and audited execution. Cron drives scheduled work independently of browsers. Optional outbound-only Python companion runs Ollama. Default to manual control and no cloud inference.

## Runtime and persistence

The static Vite client sends same-origin JSON to /api. Hono validates the owner session and origin on writes. The Google callback also binds authorization to one browser. Companion endpoints have a separate device credential. No model output is parsed as an executable action.

1. Google history or an initial bounded sync updates the message cache. An expired history cursor restarts a bounded import.
2. The Pages scheduler checks for a due workspace every minute. It checks the daily meter and pause flag, then syncs and runs a bounded engine pass. Leases and unique keys protect duplicate processing. Cron maintains expiration and heartbeat data even during pauses.
3. The planner evaluates literal rules and risk signals. Only permitted private task actions proceed automatically. Explicit owner sends use an encrypted outbox. Uncertain delivery requires manual Sent verification.
4. Assistant questions retrieve a bounded evidence set and saved preferences. The owner selects excerpts, a paired local device, or consent-gated inference. Pairing uses outbound polling. Memory edits clear queued and saved AI jobs.
5. TanStack Query refreshes views. Command Center counts use recent windows. Local calendar presentation and dashboard priority reminders have separate time zone preferences.

## D1 schema

See database/migrations for exact indexes and fields. A database and key serve the test group. Workspace IDs scope tables and encrypted content.

| Table | Responsibility |
| --- | --- |
| records | Bucket and id primary key. AES-GCM value bound to both identifiers, timestamp for ordering. Includes sessions, preferences, mail, grant, jobs' sensitive fields, timers and audit events. |
| attempts | Hashed client address and login throttle window |
| engine_jobs | Job identity, owner, state, priority, due time, attempts and lease |
| ai_device | One pairing slot with hashed credentials and device heartbeat |
| ai_job | Encrypted questions, evidence and replies with claim metadata |
| ai_budget | Daily inference reservations |
| usage_daily | Observed API requests, scheduled passes, D1 reads, writes and last measured size |

## HTTP API

Only the health and session probes, login and independently authenticated device endpoints work without an owner session. POST requests from the app require the configured Origin and JSON. Errors return an error field. All endpoint names below use the /api prefix.

| Path | Method and payload |
| --- | --- |
| health, session | GET for DB reachability and authenticated state respectively |
| login, logout | POST password or an empty object respectively. Login sets an HTTP-only cookie for 12 hours. |
| settings | GET or POST a subset of paused, cloudAI, mode |
| status, audit | GET recent scheduler and resource status or the last 100 audit entries |
| memory | GET recent preferences. POST text to add, id and text to edit, id alone to delete. |
| erase | POST confirm equal to ERASE after pausing and disconnecting. Invalidates all sessions. |
| ai | GET device and inference status and recent questions |
| ai/ask | POST question, mode and optional consent. Modes are rules, local, hybrid and cloud. |
| ai/pair, ai/revoke, ai/clear | POST an empty object for pairing code, device revocation or clearing jobs |
| companion/pair, companion/claim, companion/result | POST pairing code, then bearer-authenticated requests for work and answers. See local-companion/mailos.py. |

[Google endpoints](docs/google.md) · [Outbox and workflows](docs/engine.md) · [Mail preferences](docs/mail.md) · [Modes](docs/modes.md) · [Inference](docs/ai.md)
