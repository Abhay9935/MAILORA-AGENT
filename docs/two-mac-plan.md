# MAILORA development split

Use Node 24 and the free plan on both machines. This is a split by feature count. The work varies in size. The last two items require outside decisions.

## Part A · This chat · 19 items

Own the mail composer, Gmail account handling, sync, automation engine and assistant. Keep the current Gmail login and existing workspace data working.

- [x] A01 Rich-text composing, preview, Gmail drafts, HTML and plain-text delivery
- [x] A02 Multiple Gmail mailboxes under one login, with explicit account selection and isolated tokens, sync and outbox
- [x] A03 Complete mailbox sync with resumable backfill within storage limits
- [ ] A04 Real-time push notifications with explicit opt-in
- [x] A05 Automatic inbox cleanup with preview and reversible actions
- [x] A06 One-click unsubscribe for supported senders with confirmation
- [x] A07 Recurring emails with pause, cancel and duplicate prevention
- [x] A08 Multi-step workflows with retries and activity history
- [x] A09 Optional automatic replies with user-defined limits and loop prevention
- [x] A10 Behavior-based prioritization with explanations and reset
- [x] A11 Scheduled daily briefings with timezone controls
- [x] A12 Meeting rescheduling with conflict checks and approval
- [x] A13 Recurring calendar events, including editing one occurrence or the series
- [x] A14 Generative AI across browsers where free local inference is feasible
- [x] A15 Semantic search across the inbox
- [x] A16 Voice commands with confirmation for changes
- [x] A17 Optional ongoing style learning with user review and deletion
- [x] A18 Negotiation assistance within user-defined limits and approval before sending
- [x] A19 Independent research with sources and explicit approval for sharing data

### Part A usage and limits

- Integrations → Add Google account. Verify each Google account and grant Gmail separately. Switching changes all tabs in that browser. Signing out removes the switch list. No persistent account links.
- Integrations → Sync older mail. The scan checks up to eight messages during a quiet sync. It can pause at free limits. The inbox shows pages of 150 messages. Large attachments stay in Gmail.
- A04 is partial. Optional visible-tab checks run about every 30 seconds. Authenticated Gmail watch support needs an existing no-cost Pub/Sub setup and live delivery tests. See [alert setup](faster-alerts.md).
- Integrations → Preview cleanup. Archive at most five read promotions older than 30 days. Optional daily runs. Only the last batch has Undo.
- Unsubscribe appears on newly fetched mail with a supported single mailto List-Unsubscribe address. The user confirms before sending. HTTPS-only lists are unsupported.
- Compose → Repeat scheduled delivery. Choose 2–12 sends with a fixed interval of 1, 7 or 14 days. Combined copies must fit 1 MB. Pause, resume or cancel in Outbox. Resume skips missed dates. Check Sent before retrying an uncertain delivery.

- Workflows → New workflow. Schedule 2–10 private review steps, one every 24 hours. Failed timers retry after 15 minutes. Agent Activity shows outcomes. Steps propose tasks and never send mail.
- Integrations → Automatic replies. Up to five approved addresses for 1–7 days. At most one fixed message per address per rule. Only qualifying newly synced unread messages from the last hour. Review Gmail Sent for delivery.
- Smart Inbox → Sender priority. Rank each page by distinct clicks and reset the stored history. Command Center → Scheduled briefing. Select the local time and zone. A snapshot appears after a scheduled run, with recent unread mail and deadlines.
- Calendar → Choose a timed event to reschedule. Check overlaps on the primary calendar and confirm guest updates. Create 2–12 daily or weekly meetings. Open an instance to edit one or choose Edit entire series for supported recurrence rules. Calendar permission is optional and subject to Google approval.
- AI Assistant → Use your own local model. Load a compatible, trusted GGUF chat model or an embedding model under 1.5 GB each. Models are user supplied. Search by meaning uses the cached inbox, not uncached messages or attachments. Speed and quality depend on the model and device. A tiny test model verified execution in Chromium only.
- AI Assistant → Dictate locally. On browsers with local speech support try “open Smart Inbox” or “create task call Alex”. Task creation requires confirmation.
- AI Memory → Enable daily suggestions. Review and save explicitly. Stop and delete suggestions to clear. Restore defaults separately for saved preferences.
- Open a message → Prepare a counteroffer. Set the offer, target and private price limit. Review the draft before sending. AI Assistant → Research a public topic. Approve public search terms for Crossref. Returns up to five cited publications with excerpts when available. No browsing arbitrary sites.
- Normal sign-in lets Google choose whether to show the account picker. Returning connected accounts open Smart Inbox. Use another Google account explicitly requests the picker. Google controls security warnings, consent and verification.
- Checked items indicate implemented beta functionality within the limits above. External delivery, device compatibility and live Google grants still need user testing.

## Part B · This chat · 20 items

Open Contacts to review names from mail, save a profile, add private notes or write a message. Google Contacts is optional. Each workspace can store 500 addresses with saved details or dismissed suggestions.

Relationship Graph shows up to eight matches at once. Search or select someone in the list to bring them into view. The score uses up to 150 cached messages. Each message adds five points up to 40, recent activity adds up to 40 fading over 90 days, and two-way mail adds 20. Suggestions use two-way exchanges with a 14-day gap or a question mark in the latest incoming subject after three days. Review the conversation before acting. Dismissed suggestions stay hidden until restored.

- [x] B01 Interactive relationship graph with search and a keyboard-accessible list
- [x] B02 Relationship strength from message frequency and recency, with an explanation
- [x] B03 Contact enrichment from permitted mailbox data with user review
- [x] B04 Networking suggestions with reasons and dismiss controls
See [beta usage, limits and audit evidence](release-review.md). B08–B14 have owner-only read adapters, setup indicators and synthetic tests. They stay off pending provider credentials and live validation. B19 has an updated [review guide](google-verification.md). Real reviewer access and consent recording remain open. B20 covers preparation only.

- [x] B05 In-browser OCR for scanned PDFs with page and memory limits
- [x] B06 Word and Excel previews, with macros and external links disabled
- [x] B07 Attachment categories using file type and name, with manual correction
- [ ] B08 GitHub integration
- [ ] B09 Slack integration
- [ ] B10 Notion integration
- [ ] B11 Telegram integration
- [ ] B12 Outlook integration
- [ ] B13 Zoom integration
- [ ] B14 WhatsApp integration
- [x] B15 Advanced analytics and reporting with date filters and export
- [x] B16 Offline mailbox access with opt-in, encrypted local storage and removal on sign-out
- [ ] B17 Native Android and iOS apps. An offline reader prototype exports bundles for both platforms. Native installers, full features and device checks remain open. Store publication may require fees.
- [x] B18 Infrastructure optimization. Benchmark with synthetic mailboxes and document free-tier limits. Coordinate database changes with Part A.
- [ ] B19 Google verification preparation. Check actual scopes, privacy disclosures, demo and reviewer access. The owner submits and Google decides.
- [x] B20 Production audit preparation. Document data flows, retention, access controls and tests. The owner handles any independent assessment.

For each integration, start with a read-only use case, minimum permissions, connect, disconnect, failure handling and mock tests. Keep it disabled until the owner configures the provider and validates live access. If free access is unavailable, record the blocker. Do not activate a trial, pay for APIs or mark a mock as live.

## Working together

- Part A owns apps/api/google*.ts, identity.ts, workspaces.ts, engine*.ts, ai*.ts, apps/web/Mail*.tsx, Assistant.tsx and MessageHelp.tsx.
- Part B can use apps/web/relationships, apps/web/documents, apps/web/reports, apps/api/integrations, apps/web/integrations and mobile. Part B owns Attachment.tsx. Keep new tests in distinct files.
- Coordinate changes to navigation, API routing, shared schemas, package files, database migrations, privacy pages and service workers. Part A handles final integration and Cloudflare deployment. Keep the current live site and HeyTavo untouched on the Mac.
- Each feature should include tests, mobile checks, empty and error states, a short usage note and any outstanding restrictions. Sync small reviewed changes regularly. Never share passwords, personal mail, Google tokens or production environment files between machines.
- Separate Google approval, provider credentials, store access and independent review from code completion. Keep cloud AI disabled and stay on free plans.

### Connection update

All seven local export previews and task review are available. Personal authorization code for five providers is tested with synthetic responses and disabled pending registrations. See personal-connections.md for supported formats. Android and iOS project files and JavaScript bundles have been generated. Physical device testing and installers are pending. Pub/Sub remains off.
