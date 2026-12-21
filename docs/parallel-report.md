# MailOS parallel engineering report · Tasks 50–60

**Release decision — hold.** [Source branch](https://github.com/Abhay9935/MAILORA-AGENT/tree/codex/mailos-50-60) includes main at fa714a6 and primary work through 5091713. The code under test is 3e5036f. The primary team retains Tasks 1–49. Neither primary branch was modified. No staging or production URL was supplied or created. Wrangler reported no authenticated account. No real mail, remote migration, provider calls with private content, model enrollment or paid service was used.

[Acceptance matrix](qa-matrix.md) · [Independent review](qa-audit.md) · [UI audit](qa-journeys.md) · [Architecture and API](../ARCHITECTURE.md) · [Privacy](../PRIVACY.md) · [Install and update tests](pwa-shell.md) · [Device checks](pwa-platforms.md) · [Web Push](push.md)

## Ownership and evidence

Seven parallel roles covered the 36 responsibilities. The tester roles are scenarios exercised by automation and review, with no claim of separate human participants. The primary implementation remains the source of truth for provider and AI behavior. Role IDs correspond to Task 50.

| Owner and workstreams | Delivered changes and independent checks | Follow-up |
|---|---|---|
| Integration lead · 1 product, 2 architecture, 3 technical lead, 4 cost, 7 frontend, 35 DevOps | Branch synchronization, protocol, shell integration, search, mobile focus, test runner and reports. Reviewed specialist changes and ran the integrated suite. | Coordinate remote validation with primary owner. Check actual plan and usage. |
| App shell · 5 UI, 8 responsive, 26 performance | Vite resource integrity, manifest, icons, launch, service worker and update tests. Lead reran browser installation and recovery. | Confirm native launch on each target OS and monitor storage pressure. |
| Push UI · 6 UX, 9 accessibility | PushPreferences, permissions, recovery and compatibility reference. Lead ran denial, grant and quiet-hour checks. | Screen reader and actual permission prompt on devices. |
| Push services · 10 backend, 14 integrations, 15 background | push.ts, scheduler hook, optional production schema, transport tests. Lead reviewed limits and reran suites. | Test real alerts and Calendar permission in staging. |
| Drafts · 11 database, 24 privacy | OfflineVault, OfflineDrafts, offline.ts, revision tests. Independent browser run exercised network loss, reload and sync. | Check storage eviction on target devices and communicate conflict recovery. |
| Independent reviewer · 12 Gmail, 13 OAuth, 16 AI architecture, 17 local, 18 cloud, 19 autonomy, 20 memory, 21 evaluation, 22 injection, 23 security, 25 reliability, 27 review, 36 audit | Read provider and policy paths, reproduced AI-01, built isolated restart harness. Lead reviewed fix and repeated tests. | Real grants, controlled messages, inference quality, extended outages and remote cost review. |
| Independent QA · 28 student, 29 business, 30 developer, 31 professional, 32 novice, 33 power user, 34 E2E | qaJourneys.spec.ts, UX review and screenshots. Lead reran student and negotiation records, all sidebar pages, logged-out briefing, connector and keyboard scenarios. | Live research, meeting and onboarding journeys, broader human usability and accessibility checks. |

## Local results

The integrated run used Node 24, Python 3.12, Chromium 156 on Linux, local Workers and isolated D1. The runner stopped on errors. A previous run failed on cross-tab logout. After the fix all 17 Playwright tests completed in 2.4 minutes, 104 Vitest tests in 26 files passed, and all eight companion tests passed including native PDF/OCR. TypeScript, production Vite build, all five local migrations, Wrangler dry run and shell upgrade tests passed. No new migration is needed. The Worker dry run reported 997.56 KiB, 180.35 KiB gzip and 31 static files. The initial JS bundle was 478.95 kB, 157.74 kB gzip.

The 22-destination browser checks took 12.9 s at 1440 px, 15.9 s at 820 px and 16.3 s at 390 px including navigation, assertions and sign-out. These timings are test durations. They do not measure network latency in production. Desktop installation in a disposable Linux Chromium profile succeeded twice with explicit standalone preference. The default launch did not demonstrate standalone. No physical-device result is implied.

The independent accelerated run exercised 120 scheduled triggers, including a database interruption, restart, pause, unavailable companion, duplicate import and quota deferral. It recorded 924 application-metered writes and 98,304 database bytes in 63.082 s. A final 40-trigger rerun recorded 348 writes and zero outgoing Worker fetches. These are local observations. Provider and free-tier compliance remain unverified.

[Desktop](screens/qa-1440.png) · [Tablet](screens/qa-820.png) · [Mobile](screens/qa-390.png) · [Device settings](screens/qa-device.png) · [Offline editing](screens/qa-offline.png)

## Defect register

| ID | Reproduction and impact | Fix and regression |
|---|---|---|
| AI-01 P1 | Target a message with a confidential subject, routine body and 100 newer messages. Cloud routing could miss the sensitive field. | Screen the exact subject, sender and body. ai.test.ts reproduced and passed. Primary owner can review commit fe0aab3 separately. |
| SESSION-01 P1 | Open Tasks in another tab, sign out on mobile. The original cross-tab listener removed the observed session query and the second view remained visible. | Cancel queries, keep session observer attached, remove private cache and explicitly switch to signed out. pwa.spec.ts failed before and passed after. |
| UX-01 P2 | Open an unlinked inbox dashboard with network connectivity. “Offline” suggested connection failure. | “Not linked” and a distinct offline banner. Verified in pwa.spec.ts. |
| UX-02 P2 | Use the mobile drawer with Tab. Background controls could receive focus. | Focus active destination, wrap Tab and restore focus on Escape. Browser regression passed. |
| UX-03 P3 | Slow session probe offered only a logo. | Added a status announcement, connection retry and sign-out failure text. Full assistive technology audit pending. |

## Reproduction and integration

Use Node 24, Python 3.12, Poppler, Tesseract, a Chromium installation and a free port 8787. On systems without system Chromium use the Playwright install command. From the checkout run the following. A prepared checkout already has dependencies. Only generate local credentials when needed for manual use. Preserve an existing encryption key.

```sh
npm ci
python -m venv .venv
.venv/bin/python -m pip install 'pytest>=8,<10'
npx playwright install chromium
export WRANGLER_SEND_METRICS=false
CAPTURE_QA=1 scripts/qa-local.sh
node scripts/qa-install.mjs
node scripts/qa-background.mjs 24 100
test -f .dev.vars || node scripts/init-local.mjs
npx wrangler d1 migrations apply DB --local
npm run dev
```

In a restricted cloud shell use writable npm and Wrangler locations before running commands. This run used `npm_config_cache=/tmp/mailora-npm` and `HOME="$PWD/.wrangler/home"` during local validation. The local runner invokes only `wrangler deploy --dry-run`. The installation probe uses a full Chromium browser and a separate local static origin on port 4179. See [deployment controls](../DEPLOYMENT.md) for the primary owner's procedure.

1. Before integration fetch origin/main and origin/work again. Review any new commits and merge on the parallel branch only, preserving primary changes. Retest all merged code. Never force-push. Review overlap in Worker routing, scheduler, settings, header navigation and production schema. Compare against work for the parallel delta.
2. With the primary owner's confirmed completion and an approved private staging target, provision a separate free D1 database, test-only keys, a controlled OAuth mailbox and a test device. Keep production credentials and live accounts out of staging. Verify HTTPS, authorized Gmail sync and self-delivery, Calendar, connector scopes, local companion and cloud consent, policy limits and real push. Exercise restart and longer closed-client operation across quota resets. Record actual costs, job histories and Sent reconciliation.
3. Require the independent auditor, primary owner and release approver to clear the matrix and outstanding high-priority findings. No automatic merge or release. Only after coordinated promotion, recheck URL, authentication, owner isolation, D1, sync, scheduler and AI using controlled data. Stop processing and coordinate rollback on any critical regression.

No ongoing watcher is installed. Rerun the branch checks on new upstream commits. A clean local run cannot substitute for staging, hands-on device acceptance or owner approval.
