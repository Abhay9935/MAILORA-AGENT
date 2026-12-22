# MAILORA handover and release gate

## Phase 0 · source and audit

Work in [codex/mailos-50-60](https://github.com/Abhay9935/MAILORA-AGENT/tree/codex/mailos-50-60) only. This Linux checkout contains a single-owner MailOS Worker. The GitHub review found main at fa714a6, work at 4feee41 (includes the previous parallel PR), and the prior parallel tip at 43b892b. The work merge and prior parallel tip have identical trees. The parallel checkout fast-forwarded to work and retained the in-progress changes. No Mac checkout, Android/iOS prototype, Pages config, ownership file or earlier load harness was present. The Mac working tree may contain newer files. Compare the supplied source on a separate branch before porting any fixes. Never point this Worker at a shared database. Its single encrypted owner namespace cannot safely implement public signup.

The owner reported deployment 15f7c47c-5817-4473-aae5-f968bb05f503 at https://mailora-agent.pages.dev. The network denied the public homepage check and Wrangler could not list Pages deployments without account authorization. The deployment, its revision, Search Console status and current production behavior remain unverified. No production or staging write, private account test, billing activation or unrelated project change was made.

Read [the requirement matrix](qa-matrix.md), [original independent report](parallel-report.md), [security findings](qa-audit.md), [architecture](../ARCHITECTURE.md), [Google setup](google.md), [other accounts](accounts.md) and [provider setup](connectors.md) alongside this document. The following is a code and test audit of the available tree only. Complete applies to the named local behavior. External services require their own evidence.

| Phase | Complete locally or present in code | Partial, missing or blocked |
|---|---|---|
| 1 | Controlled questions, rules, consent gates, paired job protocol, editable memory | Real model quality, multilingual support and Gmail context across secondary accounts unverified. No running Ollama or cloud model |
| 2 | Primary Gmail client, cached search, drafts, delayed dispatch, labels, snooze, newsletter rules | Additional Google and Outlook mailboxes are read-only. Provider sends, sync and reconciliation need a test grant. No offline mailbox by default |
| 3 | Durable jobs, visual rule forms, review, pause, policy, tasks, scheduled follow-ups and history | Limited trigger and action vocabulary. Live workflow side effects and sustained cloud processing unverified |
| 4 | Derived relationships and commitments, scoped People lookup | No full contacts CRM or two-way Contacts sync |
| 5 | On-demand bytes, restricted previews and companion extraction | No complete Office viewer or Drive indexing. Test real document sets with authorization |
| 6 | Scoped Google, Graph, GitHub, Notion, Slack and Telegram adapters | Registration and live verification pending. WhatsApp Business and Zoom absent |
| 7 | Gmail history cursors, D1 usage guard, bounded work | Public multi-user capacity unknown. No Pub/Sub |
| 8 | Installable PWA, encrypted offline drafts, updates, push controls | Mac, Windows, iOS, Android, real push delivery and native prototype unavailable |
| 9 | Owner authentication, encrypted grants, pause and disconnect, erase controls | No public workspace isolation, direct signup or Google sign-in. Owner erasure is installation-wide |
| 10 | Worker OAuth setup and scope documentation | Public Pages copy, ownership file, Console status and verification externally blocked |
| 11 | Activity counts, response timing, budget, keyboard navigation and themes | Broader analytics, accessibility and help need review |
| 12 | Isolated test harness and release checklist | Staging and production verification blocked. No deployment authorized |

**Requires paid services** · No paid functionality was activated. Distribution programs and a possible independent Google security assessment need separate cost review. Heavy continuous traffic, unbounded storage and guaranteed model availability cannot be promised on free quotas. No paid fallback is configured.

**Baseline** · Type checking, eight companion tests and Vite build passed. First unit rerun passed 108/109. The stale writer case retained a Node 24 Web Lock on a synchronous callback exception. A rejected promise released the lock in the same reproduction. Also investigate browser permission transitions in the expanded suite. Record integrated results below.
