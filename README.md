# MailOS

**Your inbox. Managed autonomously.**

Open signup Gmail beta. Start with the [tester guide](docs/testers.md) for login, Gmail and background sync. The app runs locally with Cloudflare’s Worker runtime and D1. It starts with no messages, manual review and cloud inference disabled. Verify each real mailbox after consent. See [coverage and gaps](FEATURES.md) before connecting private data.

![MailOS command center before connection](docs/screens/dashboard.png)

## Start locally

Use Node 24. In a fresh checkout run the following once.

```sh
npm ci
node scripts/init-local.mjs
npx wrangler d1 migrations apply DB --local
npm run dev
```

Open the local address in [Deployment](DEPLOYMENT.md). Sign in using ADMIN_PASSWORD from the private .dev.vars file. Keep KEY stable. In a prepared workspace skip initialization if the file already exists. Start with a task, open the command palette with Ctrl/Cmd + K, then try Agent Control Center. Use Integrations only after completing the [Google setup](docs/google.md). The local runtime can call real services after authorization. Use a dedicated test mailbox.

| Directory | Purpose |
| --- | --- |
| apps/web | React workspace, inbox, assistant and workflow screens |
| apps/api | Hono Worker, encrypted D1 storage, Google APIs, scheduling, policy and inference |
| database/migrations | Ordered D1 schema changes |
| local-companion | Python device polling, local Ollama generation and document analysis |
| scripts | Credential initialization and guarded release tooling |
| tests | Vitest and Playwright suites |
| docs | Operator guides and [screenshots](docs/screens) |

[Architecture and API](ARCHITECTURE.md) · [Security](SECURITY.md) · [Privacy](PRIVACY.md) · [Deployment and rollback](DEPLOYMENT.md) · [Test report](TEST_REPORT.md)

[Mail controls](docs/mail.md) · [Agent permissions](docs/engine.md) · [Priority modes](docs/modes.md) · [Assistant and companion](docs/ai.md)
