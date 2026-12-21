# MailOS local validation

Node 24, Linux, Chromium and local Wrangler D1. All five migrations applied. TypeScript, production Vite build and Wrangler dry run passed. The Worker bundle includes static assets and DB. Cloud AI was disabled. There was no external deployment, real OAuth grant, mailbox access, actual email delivery or paid activation. Current official policy and pricing pages returned HTTP 403. Wrangler reported an unauthenticated account.

| Suite | Result | Boundary |
| --- | --- | --- |
| Vitest | 96 passed across 24 files | Includes SQLite-backed D1 adapters, cryptography, policy checks, mocked provider responses and AI routing |
| Python pytest | 8 passed | Companion, document parsing, PDF and actual Tesseract OCR. No live model generation |
| Playwright | 6 passed | Local Worker, isolated D1, Chromium desktop and mobile viewports. Mail rendering uses controlled Google fixtures. |
| Remote infrastructure | Unrun | Requires Cloudflare account, plan verification, D1, secrets, OAuth setup and policy review |

Run from the checkout after dependency installation. Set up a Python environment with pytest and the native dependencies in [AI guide](docs/ai.md). Stop any development server on port 8787 first. On machines without system Chromium run npx playwright install chromium first.

```sh
python -m pytest -q local-companion
node scripts/deploy.mjs
CAPTURE=1 npm run e2e
```

The dry run invokes npm run check, npm run test, npm run build and Wrangler. CAPTURE updates the [owner lock](docs/screens/login.png), [dashboard](docs/screens/dashboard.png) and [agent controls](docs/screens/agents.png) screenshots. Browser tests provision disposable credentials and a separate .wrangler/e2e-* database. A new delay field initially made a required-input selector ambiguous. Targeting the required email field fixed the check. All six scenarios passed together after the fix.

## Scenario matrix

Numbers correspond to section 44 of the brief. Partial coverage identifies the tested component only.

| Cases | Evidence and gaps |
| --- | --- |
| 1, 3–6 | engine.test.ts and ai.test.ts cover deadline inference, dangerous instructions and sensitive-data routing. No end-to-end professor, GitHub, automatic newsletter archive or full phishing evaluation |
| 2, 9–10, 21 | mail.spec.ts tests reply addressing. engine.test.ts checks cancellation and delivery safeguards. journeys.test.ts checks same-thread stop conditions and retries. Draft generation uses test fixtures. No live delivery |
| 7 | local-companion/test_document.py covers local PDF and OCR. Companion handoff uses mocked data. Live attachment transfer pending |
| 8 | mail.test.ts and googleSlots.test.ts cover time-zone boundaries, working hours and alternate slots. Live conflict and invitation tests pending |
| 11, 29 | accounts.test.ts rejects incorrect identities and missing scopes. unified.spec.ts checks separate IDs and paging for secondary mailboxes. No live multi-account connections |
| 12, 17, 23 | google.test.ts covers renewal, history recovery, scopes and throttling. Repeated processing uses unique job keys. Historical search not validated live |
| 13–15 | ai.test.ts covers consent, mocked cloud quota, offline routing, claims, lease recovery and revocation. Companion tests cover local embedding response handling. No live Ollama reconnection |
| 16, 18–20, 24 | engine.test.ts covers concurrent claims, stale leases, uncertain sends, paused delivery and one-step workflow completion. dashboard.spec.ts verifies pause. setup.spec.ts verifies all five staggered triggers and seven service results. Remote restart and in-flight provider interruption untested |
| 22, 28, 30 | dashboard.spec.ts covers memory changes, access denial, origin rejection, settings concurrency, erasure and session invalidation. Does not verify deletion of provider data or backups |
| 25–27 | work.spec.ts and mail.spec.ts exercise mobile persistence, unsafe markup and reply. dashboard.spec.ts checks keyboard navigation. Full keyboard, screen reader and cross-browser audit outstanding |

Review the [remaining features](FEATURES.md) and [release checklist](DEPLOYMENT.md) before considering production use.
