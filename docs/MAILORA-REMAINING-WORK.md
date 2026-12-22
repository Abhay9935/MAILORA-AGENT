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

## Recovery and background verification · Tasks 52–56 and 60

- The synchronous stale-write exception stalled Node Web Locks. The async lock callback releases it correctly. All 109 unit tests in the baseline rerun passed. Playwright passed both [recovery journeys](qa-offline.md) and the mobile [notification controls](push.md) after clearing previous permission grants and observing permission changes. All five [owner journeys](qa-owner.md) passed in an isolated repeat.
- Added the Worker compatibility flag required for redirect rejection. The isolated provider run measured two refreshes, two history reads, two downloads, one dispatch and one reconciliation. No unexpected calls. The separate Python polling run passed pairing, local model unavailability, restart, pause, controlled model response, document extraction and revocation.
- The 60-cycle scheduler run completed 300 triggers in 124.756 seconds, 2,220 metered writes, 98,304 bytes, zero outbound attempts. These are accelerated local tests with deliberate interruptions. Real delivery and sustained operation with the laptop off still need approved staging.

## Phase 1 · assistant

Added [writing and review tools](ai.md), scoped lexical search, thread review, tone, proofreading, translation requests and weekly summaries. The local companion default is llama3.2:3b. Seventeen AI tests and a mobile browser journey exercised consent and controlled results. No installed model or device quality evidence is available. Review generation before use. Secondary accounts are outside assistant search.

## Phase 3 · automation

Added bounded recurring private reviews to [Workflows](engine.md). The SQLite regression advanced a missed schedule under concurrent ticks, checked exactly one review, reached the limit and verified timer cleanup. All ten engine tests passed. Rule-based private tagging and partial provider organization remain distinct. Arbitrary automatic Gmail labeling or sending is outside this planner.

## Separate history

The Mac source arrived at 70bc36a on main after this baseline. Continue the Pages application in [codex/mailora-launch](https://github.com/Abhay9935/MAILORA-AGENT/tree/codex/mailora-launch) and consult its version of this file. Do not merge this single-owner implementation directly into the multi-workspace application. The single-owner code and its measurements are retained separately for review. They are not launch evidence.

For this variant, see [mail and document tests](mail.md), [contacts](people.md), [accessibility](qa-accessibility.md) and [offline drafts](qa-offline.md). The local run found zero automated violations in 90 accessibility scans on the intermediate build. Six controlled mail journeys passed after the label optimization. Encrypted selected text reading and paged private export are isolated from provider credentials. The public information pages here describe only the single-owner variant and must never replace the actual Pages disclosures.
