# Agent workflows and delivery

MailOS supports one owner per database and encryption key. Do not change the owner in an existing deployment. Disconnect, erase local data and provision a separate database for another owner.

## API

All paths below require an owner session. Use JSON with the configured origin on writes. Times are Unix milliseconds.

| Method | Path | Contract |
|---|---|---|
| GET | /api/engine | Latest 200 work items, up to 200 recent events, job totals by state and counts from those work and activity windows |
| POST | /api/engine | Create with kind (task, workflow or rule), title (1–200 chars), optional detail (≤1000 chars) and due (timestamp or null). Returns the item. |
| POST | /api/engine | Change with id and action. Active items support edit, complete, cancel and snooze. Active rules and workflows can pause. Review supports approve, reject, dismiss, edit and snooze. Paused and snoozed items can resume or cancel. Edit accepts title, detail and due. Snooze replaces due with a future time. |
| POST | /api/engine/undo | Restore the previous local item from the latest change event using its revision UUID. |
| POST | /api/engine/recover | Send id, updated and action (retry or dismiss) from a failed triage job. The feed exposes the latest 30 failures. |
| POST | /api/engine/tick | Run one bounded scheduler pass, including pending sends. Does nothing while paused. |
| GET | /api/outbox | Up to 20 queued, sending or uncertain deliveries ordered by due time |
| POST | /api/outbox | Cancel a queued delivery by id. A claimed delivery cannot be cancelled. |
| POST | /api/google/send | Explicit owner delivery with Gmail compose fields, a fresh UUID key for each new delivery and optional due up to one year ahead. Reuse the same key for network retries. |

## Scope of authority

One deterministic planner reads cached INBOX messages. It also checks SENT for tentative commitments, excluding drafts, spam and trash. English keywords highlight potentially sensitive requests, commitments, opportunities, tasks and subscriptions. Candidate dates use the first ISO calendar date, today or tomorrow, at 23:59 India time. Confirm details against the original. These signals can miss risks and misread quoted text. No model output, rule, email or attachment can authorize a send or a provider change in this planner.

Manual records recommendations. Shadow records hypothetical actions without writing review items. Assisted queues proposed tasks. Autonomous creates private tasks for routine matches. Sensitive matches, commitments and opportunities always require review outside Shadow. Approval converts a review to a private task. Subject rules match case-insensitive literal substrings on mail received after rule creation. The first matching active rule in the 200 most recently updated active rules supplies a task title. Higher-risk categories take precedence. User-created workflows are single-step reminders. At the due time the scheduler completes the reminder and proposes the next task for review, regardless of triage mode. It does not certify completion of the actual objective.

## Configuring rules

Open Automations and create a rule. The sentence helper accepts “When subject contains review, create task Check PR”. Inspect the two populated fields before saving. The optional conditions panel supports literal body text, From, To or Cc, important status, attachment presence, category, active personal mode and a received-time window. Set the subject to `*` to match any subject. The sender and recipient checks extract address strings from untrusted headers and never establish identity.

Example request to POST `/api/engine` for a task proposal with a private tag and deadline

```json
{
  "kind": "rule",
  "title": "assignment",
  "detail": "Check submission requirements",
  "rule": {
    "sender": "office@example.org",
    "recipient": "student@example.org",
    "category": "task",
    "contains": "submit",
    "mode": "Exam",
    "important": true,
    "attachments": true,
    "approval": true,
    "hours": 24,
    "tag": "Study"
  }
}
```

All conditions must match. Optional `after` is inclusive and `before` is exclusive. An explicit 1–720 hour offset overrides inferred due dates for routine rule matches. Tags belong to MailOS tasks. An approval requirement or a review-only contact always prevents automatic task creation. VIP mail ranks first and even unclassified VIP messages generate a review, except in Shadow. Suspicious attachment extensions, multiple sender addresses and differing reply addresses trigger sensitive review. These heuristics cannot reliably detect phishing. A rule that fails to match leaves the standard planner in effect.

The simulation uses up to 150 cached messages and assumes the selected personal mode, or Personal when unrestricted. It ignores the proposed rule’s creation date. It estimates outcomes before per-contact restrictions and warns of overlaps with other recent rules. It never changes old messages.

## Replay and analytics

Agent Activity filters by agent, workflow or rule, action, result and browser-local date. The latest owner edit or state change can be undone when the corresponding revision and item are still in the feed. A matching encrypted event stores the previous local record for up to 90 days. Restoring also updates rule and timer indexes. Conflicting or stale revisions return 409. Creation, scheduler effects, prior rule executions, external mail and already sent messages cannot be undone.

Analytics pairs a burst of incoming messages with the next sent message in a thread, measuring from the first pending message. This describes the recent cache only and can miss older context or count unrelated replies. It excludes drafts, spam and trash. Follow-up status comes from reply monitors. Resource charts compare observed usage with local thresholds. Cloudflare account totals remain authoritative.

## Recovery and storage

The encrypted records table holds items, events, timers, active rule copies and queued mail. Timer due times, job state, owner, provider IDs and record timestamps are visible in database metadata. The engine_jobs primary key deduplicates each message and owner send request. A pass queues up to ten triage jobs, claims five atomically with two-minute leases, wakes three reminders and attempts up to three queued sends. Failures back off exponentially up to four total triage attempts. Inspect failed triage in Attention Center. Retry requires the message to remain in the cache and resets the attempt counter. Dismiss closes the failed job. Neither action applies to sends. Delivery checks pause again before contacting Gmail. Already-issued network requests cannot be recalled.

Owners can limit hourly delivery attempts to 1–20. Excess requests stay queued. Messages over 1 MB of serialized JSON including attachments are rejected. Any ambiguous response, provider failure or expired five-minute send lease goes to uncertain. Inspect Gmail Sent manually before recreating the message. MailOS never retries an ambiguous send. The delivery worker checks Sent for positive confirmation of uncertain deliveries. Reply monitoring is a separate workflow in Workflows. Triage has no arbitrary multi-step branching, autonomous reply, negotiation, mailbox modification or external rollback. Job and item history persists until erased. The recent feed has no older-page control. Source links can expire with the Gmail cache.

Run `npx vitest run --root . tests/engine*.test.ts` for controlled fixtures with real SQLite migrations, Web Crypto, a D1 API adapter and mocked Gmail delivery. These tests do not establish live Gmail permissions or production D1 availability.

## Bounded recurring reviews

In Workflows, select a review date and optionally repeat every 24 hours seven times or every seven days four times. Each occurrence creates a private review only. The scheduler never sends or modifies provider messages for these reminders. Pausing or completing stops the timer. An outage coalesces missed occurrences into one review and skips to the next future date on the original fixed interval. Daylight saving changes can shift the displayed hour. An edit of the due date resets the schedule anchor, preserving the remaining count. The API accepts a workflow with a due time and an optional repeat object containing days (1 or 7) and remaining (2–12 including the first review). The workflow record, timer and deterministic per-occurrence review are changed in a guarded D1 batch.
