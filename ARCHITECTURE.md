# Mailora architecture

The web client runs in the browser. Cloudflare Pages serves the public beta and its same-origin backend. Users sign in before choosing which Google services to connect.

```mermaid
flowchart LR
  Browser[React workspace] <-->|HTTPS| App[Mailora backend]
  App <-->|Workspace records| DB[(Cloudflare D1)]
  App <-->|Authorized actions| Gmail[Gmail]
  Scheduler[Scheduled worker] --> App
  Device[Optional local companion] -->|Poll for jobs| App
```

## Runtime and persistence

The static Vite client uses same-origin requests. Hono validates the owner session and origin on writes. The Google callback also binds authorization to one browser. Companion endpoints have a separate device credential. No model output is parsed as an executable action.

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

## Trust boundaries

Browser code and request paths are visible to users. Keep provider secrets and encryption keys on the server. Check authorization on the server for each workspace operation. See the [security model](SECURITY.md) and [retention guide](PRIVACY.md).

## Secondary backend

The EdgeOne and Turso pilot uses separate storage and synthetic accounts. It receives no public user assignments. The routing proposal is inactive. Review [isolation and rollback](edgeone/REVIEW.md) before considering a traffic split.
