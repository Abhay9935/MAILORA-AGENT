# MailOS feature coverage

Numbers refer to the original 49-section brief. The project is a single-owner development release. Provider operations have controlled tests. Production acceptance is still open.

| Sections | Implemented | Remaining limitations |
| --- | --- | --- |
| 1–4, 32–33, 41–43 | React, Hono, D1, migrations, CI, local companion and guarded Worker release | Requires live Cloudflare deployment, remote migrations and uptime verification |
| 5, 12, 24 | Linked answers, workspace queries, local and cloud routing, device pairing, browser voice controls and local semantic ranking | Semantic ranking covers 24 cached messages and lexical search covers 100. No full-history embeddings, streaming or Whisper. Live models and audio unverified |
| 6–7 | Primary Gmail with rich MIME, draft editing, previews, bulk undo, delayed sends, Sent reconciliation, paginated cache and opt-in historical import. Unified read-only Gmail and Outlook mailboxes | Polling only. Limited formatting and attachment types. Autosaved drafts remain. Secondary accounts lack sending, automation and offline sync |
| 8–10, 13–16, 21, 29–30, 38 | Four modes, task and commitment review, structured rules with preview, follow-up monitors, negotiation limits, private action undo, scheduler recovery and emergency pause | Fixed templates and same-thread reply checks. No unrestricted agent plans, automatic negotiation, universal mailbox state tracking, autonomous unsupervised replies or complete replay |
| 11, 17–18 | Contact profiles, conversation graph, VIP review, expiring memory, approved feedback, sender controls, newsletter archiving and reviewed unsubscribe drafts | Evidence limited to the recent cache. No full digital twin or automatic unsubscribe. Muting and blocking affect the subscription overview |
| 19 | Local PDF, DOCX, text, OCR, evidence search, opt-in attachment transfer and reviewed task creation | Restricted formats and sizes. No isolated parser VM. Confirm file provenance and inferred facts |
| 20, 22–23 | Calendar views, conflict detection, working hours, alternate slots, invitations, eight priority modes, scheduled and on-demand briefings | Primary calendar only. No automatic rescheduling, recurrence editor or external briefing delivery |
| 25–28, 31, 39 | Responsive shell, keyboard commands, manifest, setup checklist, activity filters, response timing, job and budget statistics | No offline mailbox, comprehensive accessibility audit or long-term reporting |
| 34–37 | Encryption, scope checks, PKCE, consent, throttling, owner caps, pause, deletion and resource thresholds | Current provider policies, account limits and compliance still need review. No automatic key rotation or independent production audit |
| 40 | Google Workspace, read-only Outlook, GitHub, Slack, Notion and Telegram | Scoped readers only for secondary services. Live access unverified |
| 44–49 | [Local validation](TEST_REPORT.md), screenshots and release guides | Live integration, security and production acceptance still required |

## Recommended sequence

1. Verify current provider terms and provision a private deployment on Workers Free. Verify sign-in, service health and scheduler continuity before authorizing a test mailbox.
2. Exercise token expiry, self-delivery, attachment handoff and AI inference with permitted test data. Compare resource metrics to provider usage.
3. Prioritize full-history retrieval, stronger isolation of document parsing, accessibility, and guided workflow expansion while preserving explicit authorization.
