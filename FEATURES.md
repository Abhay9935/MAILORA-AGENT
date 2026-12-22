# Feature coverage and remaining work

See the [current beta checklist](docs/two-mac-plan.md) for updates that supersede the original assessment below.

The 20 navigation destinations are implemented with different depths of functionality. A local pass does not establish production readiness. Sections refer to the original MailOS specification.

| Sections | Implemented scope | Gaps and next verification |
| --- | --- | --- |
| 1–4, 32–33, 41–43 | Direct signup Pages app, Google sign-in, workspace tables, admin controls, D1 and separate cron Worker | Review Google requirements, test real accounts and monitor free limits before expanding |
| 5, 12, 24 | Lexical retrieval, linked excerpts, optional local and cloud generation, pairing, quota and fallback, browser speech controls | No live model, audio or device validation. Recent 100 cached records by default, optional Gmail filter for 10 live results. No embeddings, Whisper, global semantic search, voice action execution or guaranteed answer accuracy |
| 6–7 | Plain and formatted Gmail composition, threads, labels, sender suggestions, draft autosave, signature, attachments, bulk controls, snooze, undo window via delayed outbox, history sync and search | One mailbox per user. Initial backfill limited to 50. No full mirror, push, full attachment previews, automatic draft cleanup or uncertain-send reconciliation |
| 8–10, 13–16, 21, 29–30, 38 | Four modes for deterministic task triage, review, reply-aware reminders, keyword commitments, subject rules with sentence syntax and preview, leased jobs, emergency pause, decision events | No independent research, negotiation, auto-reply, multi-step agent plans, automated mailbox cleanup, generalized rule language, automatic follow-up sending, arbitrary rollback or complete replay |
| 11, 17–18 | Explicit memory CRUD, editable contacts, private notes, interactive relationship graph, activity scores, follow-up suggestions and sender views, subscription identification | No automatic learning, digital twin, automatic unsubscribe or full preference history |
| 19 | Local text, DOCX, PDF, image OCR, extractive summary and evidence search | Manual download and task creation. Web previews and summaries for supported attachments. English PDF OCR, DOCX and XLSX text previews, category overrides. No isolated parser VM |
| 20, 22–23 | Primary calendar views, events, invitation review, conflict checks, time zones, eight priority profiles, dashboard briefing | No recurring series editor, automatic rescheduling, scheduled briefing delivery, full calendar sync, agenda agent or provider-side quiet hours |
| 25–28, 31, 39 | Responsive shell, theme, keyboard palette, manifest, real counts, setup guidance, contextual onboarding and recent activity | Opt-in encrypted offline snapshots and filtered CSV reports. No complete guided wizard or long-term analytics, comprehensive keyboard testing or WCAG certification |
| 34–37 | Encryption, throttling, state/PKCE, consent, scoped APIs, data erasure, workload thresholds and bounded generation | Provider policies inaccessible during build. No certification, full resource accounting, automatic key rotation or production security audit |
| 40 | Gmail with optional Calendar, People and Drive metadata | Live OAuth required. Seven read-only admin previews tested with mocks. Provider activation pending |
| 44–49 | Local tests, security controls, screenshots and deployment guide | [Test matrix](TEST_REPORT.md) identifies untested scenarios. Production acceptance remains open |

## Recommended sequence

1. Review current terms, validate a private staging environment on Workers Free, and exercise Google token expiry and controlled self-delivery.
2. Verify real companion and cloud inference on permitted data. Measure CPU, D1 and inference usage over a full billing cycle before expanding throughput.
3. Add full history and sent reconciliation, then multi-mailbox support per user, attachment workflows, advanced automation and additional providers. Keep manual authorization for sensitive actions.
