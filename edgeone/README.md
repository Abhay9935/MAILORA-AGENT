# MAILORA private secondary

See the [dual-backend readiness report](INTEGRATION.md) for the new branch, migration, quota gates, candidate build and rollout restrictions.

This isolated project serves a private test notice and an independent API. It has no production frontend, Cloudflare relay, active cron, OAuth, payments, public signup or traffic assignment. Only synthetic data belongs here. Read [release and privacy review](REVIEW.md) before any rollout.

## Build and verify

Use Node 24 from the repository root.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm ci --prefix edgeone --ignore-scripts --no-audit --no-fund
npm --prefix edgeone test
node --test scripts/edgeone/checks.mjs
npm run check
npm test
npm run build
npm run e2e
```

Playwright requires its Chromium browser. The browser suite creates isolated local D1 data. The secondary tests use disposable SQLite and libSQL fixtures. Generated files live under ignored edgeone/dist. Never upload the checkout. Only edgeone/dist/deploy is a Makers project. The static root is public and contains just index.html. The entry file must expose a literal onRequest declaration for the Makers scanner.

## Database

Use Turso Free, overages off and no payment method. Use a dedicated, empty pilot database in the reviewed region. Confirm the account, name, region, empty catalog and database hostname in the Turso console. Use an expiring database-specific read/write credential. No organization or account token belongs in an application.

The build replays migrations 0001 through 0009 in memory. Review edgeone/dist/bootstrap.sql and its final 11 tables, nine named indexes and expire_check_usage trigger. The earlier tester limit was removed by migration 0006. The generated file contains no users or mailbox rows. Never execute it against D1. For a **new empty database only**, supply TURSO_DATABASE_URL, TURSO_AUTH_TOKEN and independently confirmed CONFIRMED_EMPTY_TURSO_HOST to a protected local process. Run the following from the repository root.

```sh
npm --prefix edgeone run bootstrap -- --empty-mailora-secondary
```

The initializer checks the reviewed file, rejects nonempty catalogs inside a write transaction, verifies foreign keys and the resulting catalog, commits, then checks rollback. If interrupted, inspect the database before any retry. Do not use this to upgrade a populated database. Preserve the encryption key across deployments.

## Credentials and deployment

The operator can run `swift edgeone/prepare-keychain.swift` on macOS to create separate random 32-byte KEY, ADMIN_PASSWORD, TEST_ACCESS_TOKEN and SCHEDULE_TOKEN items. Existing entries are preserved. Use a dedicated Keychain item for the database URL and another for its token. Do not print values or pass secrets on command lines. Never use a primary credential.

Use [Makers Free](https://pages.edgeone.ai/document/billing-free-plan). Verify the active workspace reports plan-free, your intended private test project, direct upload, overseas. No add-ons. Use the [official Makers CLI](https://pages.edgeone.ai/document/overview) with a workspace-scoped login. Configure only these project variables in the secondary production environment, which is gated for testing.

| Name | Setting |
| --- | --- |
| ORIGIN | The exact HTTPS origin of the assigned project |
| SELF_SIGNUP, GOOGLE_POLICY_REVIEWED | false |
| GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET | absent |
| MAILORA_SECONDARY_ENABLED | true for private testing, false to disable |
| TEST_CONFIG, SCHEDULE_CONFIG | separate authenticated ciphertext from vault.mjs |

The CLI can retrieve standard environment values and may embed them in generated server files. Do not rely on display masking. This implementation adds AES-GCM before storage. Inside a trusted process call sealConfig with the local secret values, ORIGIN and role test or schedule. Store only those ciphertexts as TEST_CONFIG and SCHEDULE_CONFIG. They bind the origin and role. The scheduler envelope omits the admin password. Each request supplies a separate high-entropy unlocking capability over TLS. Treat each capability as privileged, never publish it in client code, never log headers, and never use this private gate for public traffic. Provider-native encryption at rest needs separate confirmation. Rotate the database token and reseal both configurations before expiration. Never commit environment files, deployment artifacts or CLI authentication state.

From edgeone/dist/deploy, verify the selected free workspace and link the existing project. Use a clean process environment. No .env file should contain plaintext secrets.

```sh
makers link --name "${SECONDARY_PROJECT:?Set the private test project name}" --mode link_existing --skip-env-sync
makers validate
makers build
makers deploy --name "${SECONDARY_PROJECT:?Set the private test project name}" --env production --skip-ai-gateway-sync
```

Inspect .edgeone/edge-functions/config.json for the API wildcard and check that the assets folder contains no private files. Confirm the exact project and deployment status again. Test only the project domain with redirects disabled. Anonymous API calls should get 403 while enabled. Run the authenticated smoke checks only against the assigned test project. No timer is registered. A duplicate minute/slot claim or engine key returns 409. Keep ambiguous claims for operator reconciliation. Never replay uncertain sends. Review claim retention before enabling persistent workloads.

## Rollback

Stop test clients and scheduler calls. Set MAILORA_SECONDARY_ENABLED to false and redeploy with the updated variables. Verify refusal. Old deployment URLs must fail the exact-origin check. Revoke the test DB credential if compromised and rotate capabilities. Do not delete the database, replace the stable KEY or route existing workspaces elsewhere. The primary needs no change. See REVIEW.md for future routing rollback.

## Performance

```sh
node scripts/edgeone/compare.mjs --1500 --libsql-local
node scripts/edgeone/compare.mjs --1500 --real-hour --libsql-local
```

These commands exercise the shared application in two local processes. They use the offline handler, synthetic Gmail responses, 750 users per process, 120 synchronized rounds, 20 starting messages per user, a task, a new message at minute 50 and scheduler slots. They omit the live edge gate, network and provider billing. Rows returned are not rows scanned. Local libSQL may report zero affected rows on RETURNING. The meter cannot measure actual index charges or remote size. Process CPU includes the harness. A burst's per-user latency includes local queuing.

[Edge limits](https://pages.edgeone.ai/document/edge-functions) are 5 MB code, 1 MB request and 200 ms CPU per invocation. The primary allows larger requests, so attachment parity is unresolved. [Makers Free quotas](https://pages.edgeone.ai/document/billing-plan-comparison) are 3 million invocations and 3 million CPU ms per cycle. At 50,000 secondary requests/day for 31 days this leaves at most 1.94 ms average CPU before scheduling. No confirmed outbound request count limit or permission for load testing. [Turso Free](https://turso.tech/pricing) lists 5 GB, 500 million rows read and 10 million written monthly. Verify actual remaining allowance, account totals and testing policy before increasing live traffic. No SLA or capacity guarantee.

For a small live check after deployment, inject TEST_ACCESS_TOKEN from secure storage into a child process and run `node edgeone/smoke.mjs --private-secondary`. The script pins the host, rejects redirects and prints only route names, expected statuses and timings. It makes seven GET requests. It does not create accounts or start jobs. Check plan and usage first. This is separate from all offline test commands.

See [measured results and capacity assumptions](RESULTS.md).

### Restricted token rotation and counters

Run `node edgeone/operator.mjs` on the operator Mac to read the expiry warning, D1 rolling usage and Turso plan counters. It expects Wrangler in node_modules and the authenticated Turso CLI in the private .wrangler/secondary/turso-cli directory with its separate session subdirectory. It prints aggregate counters only. Missing authentication or a token with less than 48 hours remaining returns a nonzero exit code. The local token payload is an expiry hint. Successful database operations and the gated live checks verify acceptance. The script does not schedule background work, update admission settings or refresh credentials.

For the current private test only, use a seven-day credential scoped to the named database. Restrict attempts, records and engine_jobs to read, add, update and delete. Restrict ai_job to read, update and delete, workspaces to read and update, member_sessions and mailbox_access to read and delete, usage_daily to read, add and update, and check_usage to read. Turso accepted data_add for inserts. Grant no schema, group, attachment or unrelated table permissions. This token deliberately cannot create workspaces, bootstrap the database or support public account provisioning. Verify a disposable transaction and rollback before replacing the stored credential. Never invalidate all database tokens during a routine rotation.

The [Makers build guide](https://pages.edgeone.ai/document/build-guide) limits each environment variable value to 1,000 bytes. After sealConfig, call splitEnvelope separately for TEST_CONFIG and SCHEDULE_CONFIG. Set the resulting encrypted _TAIL values first, then the corresponding heads and verify all values before redeploying the private build. Original single-value settings remain supported. Truncated ciphertext or mismatched halves must fail authentication. Keep the previous encrypted configuration for rollback until the two live roles pass. Never split or publish any plaintext secret.
