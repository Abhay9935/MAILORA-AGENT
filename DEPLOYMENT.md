# Run Mailora

Use Linux or macOS with Node 24 and npm. Work from the repository root. Install Python 3.10+ and Ollama separately for local inference. Use the [tester guide](docs/testers.md) for Pages. The standalone Worker instructions below cover the original administrator deployment.

For the separate private EdgeOne and Turso test project, see [secondary deployment](edgeone/README.md). Its bootstrap is for a new empty Turso database only. Keep it away from D1.

## Local development

```sh
npm ci
node scripts/init-local.mjs
npx wrangler d1 migrations apply DB --local
npm run dev
```

The initializer creates a mode-600 file named `.dev.vars` and refuses to overwrite an existing file. Open http://127.0.0.1:8787 and use the locally generated ADMIN_PASSWORD. Keep KEY stable across restarts. Losing it makes encrypted records unreadable. Keep both values private. Use .dev.vars.example to identify optional local Google variables. Register http://127.0.0.1:8787/api/google/callback for local Google testing. Choose a separate test mailbox. SQLite data stays under .wrangler unless you configure remote bindings. The local server still contacts authorized external APIs.

Rebuild and restart after frontend changes. In another shell, test the API and optionally trigger one **real** scheduled cycle in the development database. This may run authorized jobs, so use an isolated mailbox.

```sh
curl -fsS http://127.0.0.1:8787/api/health
curl -fsS http://127.0.0.1:8787/cdn-cgi/handler/scheduled
```

Stop the local server before running browser checks. Use fresh local data for tests. CI performs checks without Cloudflare credentials or real email. Private repositories must first verify that Actions cannot incur charges and set the repository variable MAILOS_FREE_CI to yes.

```sh
node scripts/deploy.mjs
npx playwright install --with-deps chromium
npm run e2e
```

The deployment script without arguments runs npm run check, npm run test, npm run build and npx wrangler deploy --dry-run. This bundles the application locally.

## First release to workers.dev

1. Review the current Cloudflare limits below and Google Workspace API/OAuth policies. Confirm the selected account is on Workers Free with no automatic billing or paid extras. If this cannot be verified, stay local. Reserve a free workers.dev subdomain. Ensure the Worker name mailos is unused or belongs to this deployment. Use a trusted checkout and avoid publishing unreviewed pull requests.
2. Authenticate in your terminal. Check account identity before making changes. Create D1 **once** and save the returned UUID. Reuse the same database on later releases.

```sh
npx wrangler login
npx wrangler whoami
npx wrangler d1 create mailos --no-update-config
```

3. Set up the Google OAuth web client per [Google setup](docs/google.md). Use the exact callback URL `https://mailos.<subdomain>.workers.dev/api/google/callback`. Allow only the owner as a test user while testing. Enable only the APIs needed. Never paste credentials in chat.
4. Create a private JSON file outside the checkout, using a secure editor. Make an encrypted backup of KEY and the database before upgrading. Use a separate key from local development. Do not rotate KEY without re-encrypting the records first.

```sh
umask 077
mkdir -p "$HOME/.config/mailos"
export MAILOS_SECRETS="$HOME/.config/mailos/production.json"
"${EDITOR:-vi}" "$MAILOS_SECRETS"
chmod 600 "$MAILOS_SECRETS"
```

Include exactly these string fields. Generate KEY from 32 cryptographically random bytes encoded in standard base64. Generate ADMIN_PASSWORD with a password manager using at least 24 random characters. Do this privately on the deployment machine.

```json
{
  "ORIGIN": "https://mailos.<subdomain>.workers.dev",
  "OWNER_EMAIL": "",
  "GOOGLE_CLIENT_ID": "",
  "GOOGLE_CLIENT_SECRET": "",
  "ADMIN_PASSWORD": "",
  "KEY": "",
  "GOOGLE_POLICY_REVIEWED": "true",
  "AI_TERMS_VERIFIED": "no"
}
```

5. After validating local behavior and verifying the account plan, deploy. The script validates the configuration, writes wrangler.production.jsonc containing the selected UUID, checks the bundle, applies remote migrations, uploads the application together with secrets and checks /api/health. The checked-in all-zero database ID is for local use. Avoid bare `wrangler deploy`. The plan confirmation is an operator declaration and cannot independently verify billing status.

```sh
export MAILOS_D1_ID='<D1 UUID>'
export MAILOS_FREE_PLAN=confirmed
node scripts/deploy.mjs --publish
```

6. Verify that /api/health returns JSON with ok true and private endpoints require login. Sign in, connect Google, test a draft, then inspect scheduler health after two quarter-hour intervals with the browser closed. Confirm reported failures are empty, test emergency pause and check Gmail directly before authorizing sends. A deployment can succeed before the health check becomes available. Inspect Cloudflare deployments before retrying. Deployment does not confirm OAuth, scheduler execution or AI functionality.

## Rollback

Pause the scheduler in Mailora before migration. Obtain a consistent D1 backup and rehearse restoration separately. Preserve secrets for both versions. Never roll back blindly after a send. Reconcile Gmail Sent and pending actions first.

```sh
npx wrangler deployments list --config wrangler.production.jsonc
npx wrangler rollback '<previous-version-id>' --config wrangler.production.jsonc
```

Rollback restores Worker code, not database state. Check bindings and secrets, verify that old code understands the current schema and review cron triggers separately. For incompatible changes, prefer a forward fix. If recovery requires D1 Time Travel, stop writers first, select a known-good bookmark and account for all later events that would be lost or replayed. Recheck health, authentication, pause state and queued work before resuming.

## Free-tier budget and remaining risks

The target infrastructure charge is zero. No account plan change or paid provisioning is part of the script. Official pricing endpoints were inaccessible from the build sandbox. Verify current limits for the actual account before publication.

- [Workers](https://developers.cloudflare.com/workers/platform/limits/) runs one scheduled invocation every 15 minutes, or 96 daily. The companion makes roughly 2,880 claim requests daily if continuously idle at 30-second intervals. Active jobs, owner traffic and browser polling add requests. Free CPU limits may interrupt large workloads.
- [D1](https://developers.cloudflare.com/d1/platform/pricing/) usage depends on synchronized volume, scans, cleanup, index updates and polling. Monitor rows read, rows written and storage in Cloudflare. There is no account-wide budget enforcement inside Mailora.
- [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) is unbound by default. Only after independently checking [data use](https://developers.cloudflare.com/workers-ai/platform/data-usage/), Google policy, model eligibility and free allowance may the operator set AI_TERMS_VERIFIED to yes and redeploy. Owner consent is also required. The application caps cloud requests at 20 daily with 512 output tokens each. These figures do not guarantee a neuron budget. Use rules or the [local companion](docs/ai.md) when unsure.
- Check Google API quotas and Cloudflare dashboards daily during trial use. Pause processing when nearing limits. A pause still permits health and maintenance work. Provider throttling, suspended API access, expired consent or free-plan exhaustion can delay jobs. Local inference requires an online machine and consumes its resources.

## Local usage thresholds

The dashboard displays the UTC day's observed API requests, D1 rows read and written, and the most recent database size in bytes. The Worker records one usage update per request or scheduled run. Recorded rows exclude the meter itself. The deferral check adds an estimate of one write per usage update. The scheduler defers synchronization and engine work at 70,000 API requests, 3,500,000 rows read, 65,000 estimated writes or 400,000,000 bytes. These are application thresholds, not verified provider limits. Counts are approximate under concurrency, missing metadata, failures and day rollover. Storage is sampled again with new queries. Static assets, external API quotas, CPU, account-wide usage and actual AI neurons require provider monitoring. Manual requests, delivery initiated by the owner, device polling and maintenance can continue. A connected browser refetches active queries every 30 seconds. Close idle tabs. Stay on Free without automatic overage billing. No paid service was provisioned.

## Mailora on Cloudflare Pages

Set the public origin and register the exact redirect described in [Google setup](docs/google.md). Use the Pages project mailora-agent, production branch main. The Workers publishing script above targets a different deployment and does not update Pages.

Keep the production D1 binding DB pointed at the existing database and ORIGIN set to the production origin. Set ADMIN_PASSWORD, KEY, GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in production settings before enabling access. Use the formats and policy review steps above. Keep KEY backed up and stable. Set GOOGLE_POLICY_REVIEWED only after review. Keep AI disabled. Configure the separate scheduler Worker using wrangler.scheduler.jsonc and a shared random SCHEDULE_TOKEN stored privately on both services.

Run npm run check and node scripts/build-pages.mjs from the repository root. Deploy only this build with npx wrangler pages deploy dist --project-name mailora-agent --branch main --no-bundle. Verify /api/health on the production hostname. Other deployment hostnames return 404 by design. Pages production settings supply the bindings independently of wrangler.jsonc.

### Gmail check accounting (migration 0009)

Apply `database/migrations/0009_check_usage.sql` to the D1 binding used by Mailora **before** publishing the updated API. The migration creates an empty table and a cleanup trigger. Existing daily counters remain in place. Do not reset them or change any billing settings.

A successful fast poll records its workspace timestamp and reserves one request plus the reads so far and 16 more reads in one conditional write. The request meter records any excess reads, size changes and other writes separately. Read totals are conservative. Rejected polls still count as requests. The status and scheduler use totals across both tables. The check table contains internal workspace keys and timestamps. A new daily row expires rows older than the preceding UTC day.

For a local production-code check, run `ACTIVE_MINUTES=60 node scripts/capacity.mjs 300 300 --scheduler --late-mail`. Confirm zero errors and zero missing messages. Use `--d1` with a small group to exercise the local Cloudflare emulator. The EdgeOne counter batching switches are for offline experiments only.

During rollback keep the migration. Older code can still write to the original table but ignores the separate check counters. Prefer a forward fix. If reverting, preserve the combined budget checks until the next UTC day and allow 30 seconds for old check locks to expire before resuming fast checks.
