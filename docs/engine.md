# Agent workflows and delivery

See the [tester guide](testers.md) for the multi-user Pages deployment. Each workspace supports one verified Google mailbox. The standalone owner setup below uses the original admin workspace.

## Remind me if no reply

Choose a delay in Compose, or set the default under AI Memory. It starts off. After Gmail confirms sending, Mailora stores a task and a timer together with the delivery status. A new tracked send replaces the previous countdown in that thread. Cancelling the task stops the reminder.

The scheduler checks thread metadata at the deadline. A later incoming message can complete the task during sync or at the check. Group replies and automated responses can count. Replies in a different thread do not count. If no reply is found, the reminder moves to Attention Center. There is no automatic email or push notification. A missing sent message prompts manual review. Temporary Google errors delay checks by 30 minutes. Background checks require an active Google connection and running agents.

## API

All paths below require an owner session. Use JSON with the configured origin on writes. Times are Unix milliseconds.

| Method | Path | Contract |
|---|---|---|
| GET | /api/engine | Latest 200 work items, up to 200 recent events, job totals by state and counts from those work and activity windows |
| POST | /api/engine | Create with kind (task, workflow or rule), title (1–200 chars), optional detail (≤1000 chars) and due (timestamp or null). Returns the item. |
| POST | /api/engine | Change with id and action. Active items support edit, complete, cancel and snooze. Active rules and workflows can pause. Review supports approve, reject, dismiss, edit and snooze. Paused and snoozed items can resume or cancel. Edit accepts title, detail and due. Snooze replaces due with a future time. |
| POST | /api/engine/tick | Run one bounded scheduler pass, including pending sends. Does nothing while paused. |
| GET | /api/outbox | Up to 20 queued, sending or uncertain deliveries ordered by due time |
| POST | /api/outbox | Cancel a queued delivery by id. A claimed delivery cannot be cancelled. |
| POST | /api/google/send | Explicit owner delivery with Gmail compose fields, a fresh UUID key for each new delivery and optional due up to one year ahead and optional remindDays (0–30, zero disables tracking). Reuse the same key for network retries. |

## Scope of authority

One deterministic planner reads cached INBOX messages. It excludes SENT, DRAFT, SPAM and TRASH. English keywords highlight potentially sensitive requests, commitments, opportunities, tasks and subscriptions. Candidate dates use the first ISO calendar date, today or tomorrow, at 23:59 India time. Confirm details against the original. These signals can miss risks and misread quoted text. No model output, rule, email or attachment can authorize a send or a provider change in this planner.

Manual records recommendations. Shadow records hypothetical actions without writing review items. Assisted queues proposed tasks. Autonomous creates private tasks for routine matches. Sensitive matches, commitments and opportunities always require review outside Shadow. Approval converts a review to a private task. Subject rules match case-insensitive literal substrings on mail received after rule creation. The first matching active rule in the 200 most recently updated active rules supplies a task title. Higher-risk categories take precedence. User-created workflows are single-step reminders. At the due time the scheduler completes the reminder and proposes the next task for review, regardless of triage mode. It does not certify completion of the actual objective.

## Recovery and storage

The encrypted records table holds items, events, timers, active rule copies and queued mail. Timer due times, job state, owner, provider IDs and record timestamps are visible in database metadata. The engine_jobs primary key deduplicates each message and owner send request. A pass queues up to ten triage jobs, claims five atomically with two-minute leases, wakes three reminders and attempts up to three queued sends. Failures back off exponentially up to four total triage attempts. Inspect failed rows in engine_jobs before operator intervention. Delivery checks pause again before contacting Gmail. Already-issued network requests cannot be recalled.

Hourly delivery attempts are capped at 20. Excess requests stay queued. Messages over 1 MB of serialized JSON including attachments are rejected. Any ambiguous response, provider failure or expired five-minute send lease goes to uncertain. Inspect Gmail Sent manually before recreating the message. MailOS never retries an ambiguous send. There is no automatic Sent reconciliation, per-contact policy, arbitrary multi-step branching, autonomous reply, negotiation, mailbox modification, follow-up loop or external rollback in this engine. Job and item history persists until erased. The recent feed has no older-page control. Source links can expire with the Gmail cache.

Run `npx vitest run tests/engine.test.ts` for controlled fixtures with real SQLite migrations, Web Crypto, a D1 API adapter and mocked Gmail delivery. These tests do not establish live Gmail permissions or production D1 availability.
