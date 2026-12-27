# Mailora testing

## Run checks locally

Follow the [local setup](README.md#quick-start) with Node 24. Stop the development server and use a disposable workspace. Browser tests can change or erase local test records.

```sh
npm run check
npm test
npm run build
npx playwright install chromium
npm run e2e
```

For companion changes, run `python3 -m pytest -q local-companion` with pytest installed. For the secondary backend, follow the [isolated test instructions](edgeone/README.md#build-and-verify).

Browser tests use local fixtures. The [load studies](docs/hour-capacity.md) describe simulated workloads. Neither verifies Google approval or live capacity.

## Historical editor release

The formatted editor passed type checking, 49 unit and integration tests and 12 browser checks. Mobile draft requests used a simulated Gmail endpoint. The MIME tests covered the HTML and plain-text versions, reply headers and file attachments. No live message was sent.

## Previous reply and attachment release

The reply and attachment update passed TypeScript, 47 unit and integration tests, and 11 Chromium tests. The deployed frontend was checked using a sample mailbox, sample PDF and simulated APIs. Google thread status, delivery and reply detection were tested with fixtures. No live mail was sent.

## Previous assistant and scheduler release

The free-plan assistant and scheduler release passed TypeScript, 41 tests across nine Vitest files and nine Chromium tests. Tests cover query isolation, filtering old Gmail results, deadline extraction, no-model templates, concurrent Gmail retrieval, retries, rotation and scheduler limits. The live Pages app has direct signup enabled. Model quality, live Google data transfer rates and sustained throughput under load remain unverified.

## Earlier invite-only beta

The Pages test release passed TypeScript, 35 tests in nine Vitest files and eight Chromium tests. The tests used mock Google responses and local data. Coverage includes separate workspaces, sign-in, consent, revocation, data removal, scheduling, admin controls, formatted mail and simulated browser AI. The deployed inbox, assistant and public information pages matched the build. Live health returned OK and public signup was disabled. The tester screenshots show Gmail messages. Live email delivery and real browser model quality still need confirmation.

## Earlier single-owner release

Node 24, Linux, Chromium and local Wrangler D1. All four migrations applied. TypeScript, production Vite build and Wrangler dry run passed. The Worker bundle includes static assets and DB. Cloud AI was disabled. There was no external deployment, real OAuth grant, mailbox access, actual email delivery or paid activation. Current official policy and pricing pages returned HTTP 403. Wrangler reported an unauthenticated account.

| Suite | Result | Boundary |
| --- | --- | --- |
| Vitest | 27 passed across seven files | Includes SQLite-backed D1 adapters, cryptography, policy checks, mocked provider responses and AI routing |
| Python pytest | 6 passed | Companion, document parsing, PDF and actual Tesseract OCR. No live model generation |
| Playwright | 3 passed | Local Worker, isolated D1, Chromium desktop and mobile viewports. Mail rendering uses controlled Google fixtures. |
| Remote infrastructure | Unrun | Requires Cloudflare account, plan verification, D1, secrets, OAuth setup and policy review |

Run from the checkout after dependency installation. Set up a Python environment with pytest and the native dependencies in [AI guide](docs/ai.md). Stop any development server on port 8787 first. On machines without system Chromium run npx playwright install chromium first.

```sh
python -m pytest -q local-companion
node scripts/deploy.mjs
CAPTURE=1 npm run e2e
```

The dry run invokes npm run check, npm run test, npm run build and Wrangler. CAPTURE updates the [owner lock](docs/screens/login.png), [dashboard](docs/screens/dashboard.png) and [agent controls](docs/screens/agents.png) screenshots. Browser tests provision disposable credentials and a separate .wrangler/e2e-* database. A new delay field initially made a required-input selector ambiguous. Targeting the required email field fixed the check. All three scenarios passed together after the fix.

## Scenario matrix

Numbers correspond to section 44 of the brief. Partial coverage identifies the tested component only.

| Cases | Evidence and gaps |
| --- | --- |
| 1, 3–6 | engine.test.ts and ai.test.ts cover deadline inference, dangerous instructions and sensitive-data routing. No end-to-end professor, GitHub, automatic newsletter archive or full phishing evaluation |
| 2, 9–10, 21 | mail.spec.ts tests reply addressing. engine.test.ts checks cancellation and delivery safeguards. No live reply, automatic reply proposals or response-aware follow-up loop |
| 7 | local-companion/test_document.py covers local PDF and OCR. No inbox handoff |
| 8 | mail.test.ts covers time-zone boundaries and invalid times. Live conflict and invitation tests pending |
| 11, 29 | Single owner only. No multi-account tests. Google permission and prohibited settings changes tested |
| 12, 17, 23 | google.test.ts covers renewal, history recovery, scopes and throttling. Repeated processing uses unique job keys. Historical search not validated live |
| 13–15 | ai.test.ts covers consent, mocked cloud quota, offline routing, claims, lease recovery and revocation. No live Ollama reconnection |
| 16, 18–20, 24 | engine.test.ts covers concurrent claims, stale leases, uncertain sends, paused delivery and one-step workflow completion. dashboard.spec.ts verifies cron heartbeat and pause. Remote restart and in-flight provider interruption untested |
| 22, 28, 30 | dashboard.spec.ts covers memory changes, access denial, origin rejection, settings concurrency, erasure and session invalidation. Does not verify deletion of provider data or backups |
| 25–27 | work.spec.ts and mail.spec.ts exercise mobile persistence, unsafe markup and reply. dashboard.spec.ts checks keyboard navigation. Full keyboard, screen reader and cross-browser audit outstanding |

Review the [remaining features](FEATURES.md) and [release checklist](DEPLOYMENT.md) before considering production use.
