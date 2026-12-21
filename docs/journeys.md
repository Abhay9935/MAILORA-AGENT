# Reply monitoring and negotiation tracking

In **Workflows**, choose **Watch a sent email** to monitor a routine primary Gmail conversation. Select one cached sent message from the last 30 days. Enter the objective, a 1–14 day interval, a cap of one or two follow-ups and a deadline within 60 days. The objective is a private description. It never becomes instructions or outgoing content.

## Approval and recovery

1. Creating a watch checks live thread metadata. The owner must be the latest sender in a one-to-one thread. Filters exclude extra participants, automated addresses, list and reply-routing headers, suspicious attachments and sensitive keywords. Heuristics cannot verify sender identity or recognize every sensitive topic. Check the original and exact address yourself.
2. Monitoring starts without delivery authority. Each fixed text requires a separate approval in Autonomous mode. Approval displays the address and full text. A paused watch loses pending approval. The global pause suspends processing until resumed. A changed template, manual-review contact, missing permission or changed Google connection prevents delivery.
3. Cloud cron checks at most two due watches per pass. At the due check, a reply in the same Gmail thread stops reminders. Other conversation changes escalate. While waiting for approval, the worker checks daily. It defers during Vacation, Do Not Disturb and configured quiet hours. Three failed metadata reads escalate after retry delays of 15 and 30 minutes. Quota pressure or outages can delay checks. After the last approved follow-up, one final interval remains for a response unless the deadline arrives first.
4. The worker atomically claims a unique send job for each approved step, checks permissions again and verifies the latest Gmail message ID before sending. This shares the hourly delivery cap. A reply arriving between the final check and provider acceptance can still race the request. Responses in a different thread or mailbox cannot stop the watch. Check **Gmail Sent** after interrupted or uncertain delivery. The workflow escalates and never automatically retries a send.

## Owner API and storage

All writes require authenticated same-origin JSON. Times use epoch milliseconds. The encrypted records table stores the following buckets. The timestamp on a workflow record indexes its next check, which is visible to database operators.

| Endpoint | Contract |
|---|---|
| GET /api/journeys | Up to 50 watches, newest first, with state and up to 40 recent history entries each |
| POST /api/journeys | source message ID, objective, days, limit and deadline |
| POST /api/journeys/change | id, run, version and action. Actions include approve, pause, resume, cancel and remove. Approval additionally requires exact body and to values. |
| GET /api/journeys/quotes | Up to 100 negotiations with price histories, review flag and excess |
| POST /api/journeys/quotes | Create with title, currency, side, limit, quote and optional cached source ID. Update by id, revision and action. The quote action takes a new quote. Close before using delete. |

The journeys bucket allows one record per normalized recipient. Closed records can be removed after a 24-hour cooldown. The quotes bucket accepts up to 50 manually entered offers per negotiation. Price inputs are in major units in the UI and integer minor units over the API. Currency choices are INR, EUR, USD and GBP. Buying compares against a ceiling and selling against a floor. The review flag highlights breaches without contacting counterparties or making commitments. There is no automated bargaining, price extraction, currency conversion or arbitrary branching workflow interpreter.

Run `npx vitest run tests/journeys.test.ts`. SQLite-backed tests mock Gmail and exercise reply cancellation, concurrent workers, two approved steps, retry exhaustion, uncertain delivery, emergency pause, policy changes, quiet hours, reauthorization and negotiation revisions. No live emails were sent.
