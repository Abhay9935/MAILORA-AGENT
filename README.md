<div align="center">
  <img src="apps/web/public/icon-192.png" width="72" height="72" alt="">
  <h1>Mailora</h1>
  <p><strong>A Gmail workspace for messages, drafts and follow-ups.</strong></p>
  <p><a href="https://mailora-agent.pages.dev/about">About Mailora</a> · <a href="docs/testers.md">Try the beta</a> · <a href="#quick-start">Run locally</a> · <a href="FEATURES.md">Feature guide</a> · <a href="https://mailora-agent.pages.dev/privacy">Privacy policy</a></p>
</div>

Mailora helps you spot what needs a reply and keep track of what you promised. When a teammate asks for a review by Thursday, you can open the original message, draft a response, and set a reminder if nobody replies.

![Smart Inbox showing a fictional launch review request, its deadline and the available message controls](docs/screens/inbox.png)

<details>
<summary>See more of the workspace</summary>

[Sign in](docs/screens/login.png) · [Command Center](docs/screens/dashboard.png) · [Agent controls](docs/screens/agents.png)

The screenshots use sample data.
</details>

## How it works

| Goal | Where to start |
| --- | --- |
| Find messages that need attention | Search **Smart Inbox**, review priority signals and snooze messages until you need them. |
| Write a reply | Use **AI Assistant** to work from selected mail. Check the original message and edit the draft before sending. |
| Keep a promise | Track a task or set a follow-up. Review queued mail in **Outbox** and pause automation from the toolbar. |
| Review an attachment | Extract text from supported documents or images in the browser. Check the original file for recognition errors. |

**Beta access** · Try [Mailora](https://mailora-agent.pages.dev/) with a dedicated test mailbox. Google sign-in and Gmail access are separate steps. Google may limit access during verification. The beta has no paid checkout. Sync timing depends on the scheduler and provider quotas.

**Data handling** · Some work runs on your device. The server also processes mail and can decrypt stored content. Disconnecting Google leaves cached data in your workspace. See [retention and deletion](PRIVACY.md) before connecting an account.

## Quick start

Use Node.js 24 and npm on macOS or Linux. You can explore the workspace without connecting Google or setting up billing.

```sh
git clone https://github.com/Abhay9935/MAILORA-AGENT.git
cd MAILORA-AGENT
npm ci
node scripts/init-local.mjs
npx wrangler d1 migrations apply DB --local
npm run dev
```

1. Open [localhost](http://127.0.0.1:8787) and use the administrator password generated in the private `.dev.vars` file. The initializer runs once and refuses to overwrite this file.
2. Create a task. Press **⌘ K** or **Ctrl K** to move between views. A fresh inbox starts empty.
3. For real mail, follow the [Google setup guide](docs/google.md). Local development can still change a connected mailbox.

Keep the generated key private and stable. Losing it can make existing data unreadable.

## Project guide

| Area | Code | Documentation |
| --- | --- | --- |
| React and TypeScript client | [Web](apps/web) | [Mail controls](docs/mail.md) · [Priority modes](docs/modes.md) |
| Hono, Cloudflare and D1 | [Server](apps/api) · [Migrations](database/migrations) | [Architecture](ARCHITECTURE.md) · [Deployment and rollback](DEPLOYMENT.md) |
| Automation and inference | [Local companion](local-companion) | [Workflows](docs/engine.md) · [Assistant and AI settings](docs/ai.md) |
| Quality and performance | [Tests](tests) | [Testing](TEST_REPORT.md) · [Local capacity studies](docs/hour-capacity.md) |

Cloudflare serves the public beta. The secondary backend is an isolated experiment with synthetic data. Local load tests do not establish live capacity.

## Troubleshooting

| Problem | First check |
| --- | --- |
| New mail is late | Check whether agents are paused. Try a manual sync and review [notification limits](docs/faster-alerts.md). |
| A send timed out | Check Gmail Sent and Mailora Outbox before retrying to avoid duplicate messages. |
| Local startup fails | Check the Node version, local migrations and whether another process is using port 8787. |

See [security](SECURITY.md) for account protection and [privacy](PRIVACY.md) for data removal.
