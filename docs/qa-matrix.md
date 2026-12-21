# MailOS acceptance matrix · parallel branch

The IDs follow the supplied master brief. Each row scopes the verification status to the named scenario. An adjoining gap stays open even if a component test passes. Evidence names resolve under tests/ unless explicitly qualified. Provider doubles exercise client contracts only. See [test scenarios 1–30](../TEST_REPORT.md), [API contracts](../ARCHITECTURE.md), [independent audit](qa-audit.md) and [parallel report](parallel-report.md). A dash in the findings column means no defect identified in that scenario. This is section-level traceability with feature groups, not certification of every control.

| ID and implementation | Backend | Scenario and expected behavior | Actual result and evidence | Defects or limits | Verification |
|---|---|---|---|---|---|
| 1 Single-owner workspace | Worker | Use authorized mail instead of provider UI daily | No live mailbox | OAuth and production acceptance required | Blocked by external authorization |
| 2 No paid activation | Release guard | Require reviewed secrets and plan before release | Configuration rejected invalid secrets in release.test.ts | Account billing and current terms unverified | Passed |
| 3 Web stack | Local D1 | Typecheck and bundle React and Worker | tsc, Vite and Wrangler dry run succeeded | Native speech engine absent | Passed |
| 4 Durable pipeline | Cron and jobs | Resume a private workflow after interruption | One review after restart in scripts/qa-background.mjs | Single owner, bounded work | Passed |
| 5a Hybrid inference | Rules, AI and paired leases | Consent, quota and unavailable companion prevent unapproved dispatch | ai.test.ts covered expired leases, dispatch, quota, sensitive text | AI-01 fixed | Passed |
| 5b Local companion | Device credentials | Pair, revoke and reconnect a live Ollama device | Unit tests only | No live local model or OS startup check | Implemented but untested |
| 5c Cloud model | Workers AI | Generate eligible content within verified free budget | No account-bound model call | Policy review and binding absent | Blocked by external authorization |
| 6a Unified and secondary accounts | Gmail and Graph adapters | Reject other identities, isolate page cursors | accounts.test.ts verified identities and permissions | Secondary mailboxes read-only | Passed |
| 6b Folders, labels, star, read, archive, trash, restore, bulk and undo | Gmail operations | Organize real test mail, reverse only affected labels | mail.test.ts checked mixed undo logic only | No live mailbox | Blocked by external authorization |
| 6c Thread, recipient, rich text, signatures, previews and snooze | MIME and encrypted records | Resolve addresses, escape active content, retain signature, expire snoozes | mailMime, mailPreview, mail, google and snooze unit suites | Restricted formats | Passed |
| 6d Compose, reply all, forward, CC/BCC, autocomplete, draft autosave and upload | Google APIs | Save, edit and read a controlled draft with files | Rendering fixtures only | Live round trip pending | Blocked by external authorization |
| 6e Scheduled sending, delay, cancellation | Durable outbox | Cancel queued mail, hold uncertain dispatch | engine and googleStorage tests recovered without blind retry | Claimed sends cannot be recalled | Passed |
| 6f Search, filters, pagination and historical import | Gmail API | Page real messages, filter and open a historical thread | Controlled paging only | No live performance evidence | Blocked by external authorization |
| 7a History, token refresh, stale checkpoints, dedup and rate limits | Google sync | Refresh, resume and reconcile without old-mail dispatch | google and googleStorage tests used controlled responses | Real outage and recovery open | Passed |
| 7b Gmail watch renewal | None | Optional Pub/Sub subscription | Uses polling | Separate from Web Push | Not implemented |
| 8a Supervisor, inbox and priority | Bounded planner | Triage VIPs, prioritize risks and claim once | engine, engineRules, modes suites | No full mailbox label orchestration | Passed |
| 8b Reply and review | AI and policy | Refuse mismatched Reply-To and sensitive cloud requests | ai.test.ts verified deterministic fallback | AI-01 fixed. No general factuality guarantee | Passed |
| 8c Research | Scoped connectors | Cite issue context only from authorized repo | connectorsGithub.test.ts verified fixed targets | Live pull requests unverified | Passed |
| 8d Follow-up | Reply monitors | Stop on response and prevent unapproved send | journeys and google tests | Same-thread templates | Passed |
| 8e Calendar agent | Availability | Detect conflicts and skip DST gaps | googleSlots.test.ts | Autonomous coordination incomplete | Passed |
| 8f Tasks, opportunities and deadlines | Classification | Detect action dates and escalate risky inputs | engine.test.ts | English rules, incomplete opportunity taxonomy | Passed |
| 8g Attachments | Companion | Extract text and OCR without executing files | local-companion/test_document.py | No complete spreadsheet or sandbox support | Passed |
| 8h Memory, security | Scoped preferences | Isolate guidance and reject risky inputs | ai and engine tests | Heuristic detection | Passed |
| 8i Negotiation | Quotes | Escalate offers over owner limit | journeys.test.ts and QA-29 | No automatic deal acceptance | Passed |
| 8j Analytics | Cached history | Pair replies in correct threads | engineStats.test.ts | Bounded history | Passed |
| 9a Action controls | Policy, leases and outbox | Enforce sender review, pause, cap, duplicate and new-reply checks | engineRules, engine, google tests | No recall after dispatch | Passed |
| 9b General typed executor | Partial | Validate all provider actions in a single execution layer | Private planner and separate owner actions | No universal quarantine, calendar or reply executor | Not implemented |
| 10a Manual, Shadow, Assisted and Autonomous | Mode and category settings | Compare end-to-end provider effects of each mode | Policy and settings checks only | No broad routine outbound autonomy | Implemented but untested |
| 10b Per-account and per-action autonomy across all modes | Partial | Vary permissions independently | Limited category, contact and monitor controls | Incomplete permission dimensions | Not implemented |
| 11a Editable memory | Encrypted records | Reject stale edits, expire feedback, isolate sender guidance | ai.test.ts | Full digital twin absent | Passed |
| 11b Complete profile export and conflict resolution | Partial | Export all profile data and resolve conflicting guidance | Manual editing only | No complete export | Not implemented |
| 12a Grounded assistant | Private records | Cite a private question without inference | ai.test.ts | Recent windows only | Passed |
| 12b Entire inbox streaming and speech transcription | Partial | Search complete history and stream responses | Bounded retrieval and browser speech | No full-history model or Whisper | Not implemented |
| 13 Zero-inbox state | Partial | Track every message through every terminal and deferred state | Engine jobs and review items only | No exhaustive state coverage | Not implemented |
| 14 Attention Center | Items and history | Verify edit, approve, reject, snooze, dismiss, evidence and alternatives for each risk | Some item operations covered | Complete user journey pending | Implemented but untested |
| 15a Persistent workflow | Workflow jobs | Resume one reminder, avoid duplicate review | engine.test.ts and background exercise | Reminder completion only | Passed |
| 15b Arbitrary goals | Partial | Plan conditional multi-step objectives with budgets | Fixed monitors and single-step tasks | General plans absent | Not implemented |
| 16 Commitments | Engine | Keep uncertain promises tentative, omit quoted text | engine.test.ts | Manual confirmation needed | Passed |
| 17 Contacts and relationship graph | Cached threads | Ignore drafts and spoofed display addresses | people.test.ts | Limited history | Passed |
| 18 Subscription filters | Subscription records | Restrict unsubscribe addresses and future archive candidates | subscriptions.test.ts | No automated visits, live archive pending | Passed |
| 19 Document intelligence | Device queue and Python | Analyze PDF, DOCX, text, OCR and reject unsafe files | pytest and ai.test.ts | Live handoff and parser isolation pending | Passed |
| 20a Scheduling | Time zone and availability | Avoid busy slots, convert times, handle DST | googleSlots and mail suites | No live event change | Passed |
| 20b Views, edits and invitations | Calendar | Create, reschedule, invite and verify controlled event | No OAuth grant | Recurrence and automatic agenda gaps | Blocked by external authorization |
| 21 Rule builder | Structured rules | Match all conditions, require review on risk | engineRules.test.ts | Limited sentence grammar, action set and conflict checking | Passed |
| 22 Personal, Exam, Developer, Business, Vacation, DND, Focus, Custom | Profiles | Enforce overnight quiet period and prevent privilege changes | modes.test.ts | Per-mode scheduling limited | Passed |
| 23 Daily and on-demand brief | Encrypted snapshot | Publish only once after configured local time | engine.test.ts | Meeting, workload and opportunity coverage incomplete | Passed |
| 24 Voice | Browser speech | Dictate, read aloud and review without sending | Audio and speech services not exercised | Vendor privacy and device permissions | Implemented but untested |
| 25–26 Design and navigation | React shell | Check every destination, responsive layout and keyboard focus | Three widths and mobile keyboard focus verified in qaJourneys and pwa specs | Screen-reader audit open | Passed |
| 27 Command Center | Usage, briefing and status | Show real values without connection, check pause and onboarding | dashboard, setup and pwa specs showed disconnected state, pause and setup | Provider state unverified | Passed |
| 28 Smart Inbox | Mail views | Verify threads, highlights and attachments on mobile | mail.spec.ts uses controlled fixture | Complete provider journey pending | Blocked by external authorization |
| 29 Agent controls | Owner settings | Reject stale or excessive permissions and hold paused jobs | engine.test.ts and engineRules.test.ts | In-flight calls may finish | Passed |
| 30 Replay and undo | Audit and versioned events | Reverse newest private item change only | engine.test.ts | Incomplete provider replay and filtering | Passed |
| 31 Analytics | Meter, stats | Compare measured activity with billing and approval rates | Local timing and counters only | Remote usage not observed | Blocked by external authorization |
| 32 Schema, isolation and retention | Five migrations | Initialize clean database, encrypt and bind entries, resume jobs | storage.test.ts and scheduler harness | One owner per database | Passed |
| 33 API validation | Session and origin guards | Check unauthorized reads, malformed writes and incompatible clients | dashboard and pwa specs rejected unauthorized and incompatible requests | Complete route coverage and data export pending | Passed |
| 34 Authentication and private data | PKCE, encryption, CSP, endpoint restrictions | Check PKCE, origin, message rendering, header injection and allowlists | google, storage, mailMime, push tests | AI-01 fixed. No complete security audit | Passed |
| 35 Autonomy boundary | Planner | Risky instructions override autonomous rules | engine and engineRules tests | All sensitive categories need broader evaluation | Passed |
| 36 Policy and consent | Google and AI gates | Review current terms, scope and deletion on live account | Local consent guards only | Provider review outstanding | Blocked by external authorization |
| 37 Free budget | Usage counters and quotas | Defer at threshold, retain jobs and recover | scripts/qa-background.mjs | No real billing verification or general per-workflow budget | Passed |
| 38 Recovery | Leases and outbox | Fail scheduled operations, restart, avoid duplicate import and blind resend | 120 accelerated invocations and googleStorage tests | Long-duration remote evidence missing | Passed |
| 39 Owner setup | Setup checklist | Complete all 12 stages from login through shadow evaluation | Local checklist only | Live Gmail and model pairing required | Blocked by external authorization |
| 40 Connectors | Gmail, Graph, Calendar, Drive, People, GitHub, Slack, Telegram, Notion | Verify target scopes and revocation for real accounts | Controlled adapters only | Live access missing | Blocked by external authorization |
| 41 Deployment | Wrangler | Apply remote migrations, smoke-test and roll back | Dry run only | No authorized staging environment | Blocked by external authorization |
| 42–43 Structure and teams | Shared checkout | Assign independent responsibilities | See parallel report | Primary implementation remains separately owned | Passed |
| 44 Scenarios | Mixed | Execute all 30 end to end | Component evidence in TEST_REPORT.md | Live journeys still open | Implemented but untested |
| 45 Full audit | Mixed | Exercise every control and recovery path | Focused independent audits | Incomplete coverage | Implemented but untested |
| 46–49 Definition of done, deliverables and references | Release process | Verify live system and current policies | Branch artifacts and local evidence only | External prerequisites open | Blocked by external authorization |

## Independent verification and PWA

| ID and implementation | Backend | Scenario and expected behavior | Actual result and evidence | Defects or limits | Verification |
|---|---|---|---|---|---|
| 50–51 Teams and coordination | Shared branch | Separate owners and reviewers, track work | Parallel report and specialist reports | Seven parallel roles cover 36 responsibilities | Passed |
| 52.1 First use | Owner session, Google, companion | Pair services, review and enable authorized actions | setup.spec.ts covers local configuration only | No external credentials | Blocked by external authorization |
| 52.2 Autonomous mail | Policy and outbox | Classify, draft, send, archive and follow up | Contract tests only | No live delivery | Blocked by external authorization |
| 52.3 Student | Tasks, modes, assistant | Enter deadline, enable Exam, retrieve answer without changing agent permissions | qaJourneys.spec.ts found the dated task | Professor mail and reply open | Passed |
| 52.4 Business | Negotiation records | Enforce ceiling, history and revision checking | qaJourneys.spec.ts flagged excess and rejected stale close | No external negotiations | Passed |
| 52.5 Developer | Scoped GitHub adapter | Read controlled review and retain evidence within target | connectorsGithub.test.ts | Live reply and follow-on tasks open | Passed |
| 52.6 Calendar | Availability and events | Check conflict and schedule event with guests | Alternative slots tested only | Live Google Calendar required | Blocked by external authorization |
| 52.7 Recovery | Queue, token and AI controls | Expire leases, exhaust quotas, interrupt worker and re-import | ai, google, engine and background checks | Model outage simulated | Passed |
| 52.8 Security | API, planner, adapters | Reject unauthorized access, origin mismatch, unsafe input and wrong account | dashboard, mail, accounts, engine and AI tests | AI-01. In-flight remote actions untested | Passed |
| 53 Local background | Scheduler | Finish due work after logout and restart, suppress duplicate report | qaJourneys.spec.ts and qa-background.mjs | Accelerated and local | Passed |
| 53 Remote background | Cloudflare | Sustain jobs over outages with laptop off | No staging metrics | Cloud access required | Blocked by external authorization |
| 54–56 Regression process | Local runner | Trace bugs, retest and review navigation | qa-local.sh, reports and matrix | Full interactive audit open | Implemented but untested |
| 57–58 Release gate and production smoke | Remote D1 and Worker | Verify staging and approved promotion | No deployment | Gate closed | Blocked by external authorization |
| 59 Engineering report | GitHub | Supply final production evidence | Interim branch report only | Production URL and live evidence absent | Blocked by external authorization |
| 60.1 Mac install | HTTPS | Install, open Dock icon and verify badge | MDN support data only | No macOS test device | Implemented but untested |
| 60.2 Android install | HTTPS | Install, launch shortcut, share text | Browser fixture for share only | No Android device | Implemented but untested |
| 60.3 iOS install | HTTPS | Home Screen install and permission prompt | Guidance only | No iOS device | Implemented but untested |
| 60.4 Standalone | Static build | Install and launch separate window | qa-install.mjs verified standalone display in Linux Chromium after selecting window mode | No Windows or Mac run | Passed |
| 60.5 Layout | Local Worker | Check each heading, content, alerts, width and sign-out at three sizes | qaJourneys.spec.ts, 22 destinations per viewport | UX-01. Partial keyboard coverage | Passed |
| 60.6 Offline text | Device vault | Enable, save, reload, unlock and edit without network | pwa.spec.ts recovered exact message, no plain title in local storage | No offline mailbox or attachments by design | Passed |
| 60.7 Reconnect | Encrypted D1 | Replay both revisions once after connection | pwa.spec.ts found one matching updated record, offline.test.ts checked stale writes | Needs open unlocked client and valid session | Passed |
| 60.8a Notification controls | Push routes | Reject unavailable, denied or invalid settings, test quiet hours and recovery | pushUi.spec.ts and push.test.ts verified UI, category filtering, retry and encrypted storage | Synthetic key and transport | Passed |
| 60.8b Urgent, deadline, business, approval, meeting, failure, briefing | VAPID and scheduled dispatch | Deliver private alert to controlled locked device | Synthetic receiver and dispatch only | Staging key, device and Calendar grant required | Blocked by external authorization |
| 60.9 Safe upgrades | Static Worker and API protocol | Reject corrupted shell, defer dirty reload, retain draft through two updates, reject incompatible request | pwa-test.mjs and pwa.spec.ts | Keep HTML unmodified by CDN | Passed |
| 60.10 Uninstall and reinstall | Browser | Repeat installation and removal | Two cycles in disposable Chromium profile | No physical device uninstall | Passed |
| 60.11 Session | Cookie, owner checks | Block API access after sign-out and hide content in other tab | Other tab returned to owner login in pwa.spec.ts | SESSION-01 fixed | Passed |
| 60.12 Background after close | Scheduled handler | Publish after last page closes without session | qaJourneys.spec.ts verified a single persisted snapshot on repeated trigger | Remote evidence open | Passed |
| 60.13 Share target | Service worker | Receive text via POST offline, review and explicitly import | pwa-test.mjs verified the text without a network request | OS share picker untested | Passed |
| 60.14 Badge | Notification receiver | Set app badge and clear on focus | Code paths guarded by API detection | OS visual appearance unverified | Implemented but untested |
| 60.15 Theme and shortcuts | React | Change theme and follow manifest shortcuts | pwa.spec.ts observed metadata and matching headings | OS shortcut menus untested | Passed |
| 60.16 Global search | Recent tasks and mail | Open selected persisted task using keyboard palette | pwa.spec.ts verified task filter and content | Mail results depend on cached primary messages | Passed |
| 60.17 Windows | HTTPS | Install, open from Start, inspect badge and taskbar | No Windows host | Physical device run pending | Implemented but untested |
