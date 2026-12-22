# Mailora beta review

The site remains a beta. This document prepares evidence for the owner and an independent reviewer. Google approval, a completed external audit and a guaranteed operating capacity remain outstanding.

## Try the new features

- In Smart Inbox, open a message and choose Preview beside a DOCX or XLSX attachment. Preview reads the main Word text or saved values from sheet1 through sheet3 in a separate worker. It skips macros, formulas and external links. Formulas may have stale saved results. Legacy DOC and XLS files remain download-only. Text output is limited to 30,000 characters. Preview requires a known positive size up to 3 MiB.
- Choose Scan text on a PDF to read up to three pages in English. Allow about 7 MB for the initial software download. One scan per tab, one page at a time, up to two million rendered pixels per page, with a 90-second recognition timeout. Large images may be skipped. Check dates, amounts and names against the original. Cancel stops the scan.
- Use Category to correct a guess based on file name and extension. Auto removes the correction. Up to 100 overrides per message. A changed Gmail attachment identifier can reset a correction.
- In Analytics, choose From and Through in local time. Download CSV includes event types and current record states for up to 150 recent events and 200 recent records. Exports omit subjects, addresses, titles and reasons. Jobs counted over all time are hidden while filtering.
- On a private device open Smart Inbox → Offline reading. Save with a separate passphrase of at least 14 characters. Reload once online if the service worker has just been installed. Reopen the site offline to unlock. Save again to refresh. No passphrase recovery. Lock hides the content. Remove deletes the copy.

## Data and access review

| Source | Use and access | Retention and removal | Evidence |
| --- | --- | --- | --- |
| Google identity | State and PKCE protect sign-in. Members get their own database tables. The admin manages membership. | Session lifetime is 12 hours. Sign out to end the session. | apps/api/identity.ts, core.ts, workspaces.ts and tests/workspaces.test.ts |
| Gmail and optional Google services | The server uses Google grants to sync authorized data. Encrypted records use AES-GCM with workspace, bucket and ID binding for members. The server has the key. Infrastructure operators are trusted. | Disconnect stops Google access. Cached data may remain until workspace erasure. Revoke grants with Google too. Some identifiers, counters and timestamps are visible. | apps/api/google.ts, shared.ts and tests/workspaces.test.ts |
| Documents | Attachment bytes are requested through Mailora. Text extraction and OCR run in the browser. Encrypted category overrides stay in the workspace. | Close the preview to release its UI state. Reset corrections with Auto or erase the workspace. Local downloads survive erasure. | apps/web/documents, apps/api/documents.ts and tests/documents.spec.ts |
| Offline copy | Explicit device opt-in. Up to 30 inbox messages with up to 5,000 body characters each. AES-GCM with a fresh salt and IV, PBKDF2-SHA256 with 600,000 iterations. Only the static reader is in Cache Storage. Ciphertext is in local storage. | Removed by local sign-out, disconnect, switching mailboxes through the switch control, local erasure or manual removal. Remote erasure cannot reach an offline browser. Remove separately on every device. The reader locks when hidden. | apps/web/offline, public/sw.js and tests/documents.spec.ts |
| Activity and AI | Workspace events and assistant jobs are processed server-side. Cloud AI stays disabled on the test site. | Scheduled cleanup targets 90 days for audit/events and one day for assistant jobs. Check cron health. Downloaded CSV reports stay on the device. | apps/api/index.ts, ai.ts and tests/documents.test.ts |
| Optional providers | Administrator only. Direct reads from fixed service URLs after configuration and explicit connect. Results are displayed without persistent server storage. No Gmail content is transmitted. | Disconnect removes the local connection flag. Remove any server secret and revoke provider access separately. | apps/api/integrations and tests/workspaces.test.ts |

Before public release, test account suspension, real token expiry, key rotation and recovery, backup expiry, deletion on all devices and loss of a device. Verify consent, accessibility, actual Google delivery and rollback on a separate test account. Use synthetic mail for demonstrations. Keep production credentials and mailbox contents out of reports. On an incident pause agents, revoke access with the provider, disable affected accounts and investigate using redacted records. Confirm the current support contact and incident notification obligations before launch.

## Provider setup and limits

All seven previews are disabled by default. These are owner-only beta adapters. They do not offer OAuth connection for individual users. No paid API or trial is required to run mocks. Never put tokens in source, chat, screenshots or client settings. Only test on a private staging deployment with a free eligible account. If a provider requires payment, leave it disabled.

Use a server secret named MAILORA_READ_ONLY containing a JSON object keyed by the exact service name. Each entry has a token field. WhatsApp also requires a numeric phoneId string. Only include the service being tested. In the admin workspace open Integrations, connect and preview, check results against the provider, disconnect and revoke. Use short-lived tokens and rotate manually. There is no token refresh. Remove staging secrets after testing.

| Service | Read operation | Minimum access to check with provider |
| --- | --- | --- |
| GitHub | Five recently updated repository names | Fine-grained repository metadata read for selected repos |
| Slack | Five public channel names | channels:read |
| Notion | Five shared page titles | Read content on explicitly shared pages |
| Telegram | Bot username | Dedicated test bot token. Bot tokens also permit writes, so keep isolated |
| Outlook | Five inbox subjects | Delegated Mail.ReadBasic |
| Zoom | Five upcoming meeting topics | User meeting list read |
| WhatsApp | Business number display name and quality | WhatsApp Business management access. No personal chats or outgoing messages |

## Free-plan evidence

Run `node scripts/mailbox-bench.mjs` using Node 24. The benchmark uses in-memory SQLite with synthetic 1,200-character records and 51 samples per query. Example local medians in milliseconds follow.

| Messages | First 150 | Last 150 |
| ---: | ---: | ---: |
| 150 | 0.828 | 0.262 |
| 10,000 | 0.235 | 10.419 |
| 50,000 | 0.224 | 30.423 |

Grouping category reads by message reduced 20 lookups to one in this example, from 0.010 to 0.001 ms locally. These figures exclude network, decryption and Cloudflare latency. Deep offset pagination gets slower. Evaluate cursor pagination before increasing mailbox sizes.

The internal daily usage guard in apps/api/budget.ts defers background work at 70,000 metered requests, 3,500,000 reads, 65,000 writes including estimated meter overhead, or 400,000,000 bytes of storage. This is a partial application meter. Check account-wide Workers and D1 usage in Cloudflare. Other projects and unmetered routes may consume shared capacity. No paid upgrade is enabled by this update.
