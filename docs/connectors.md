# Read-only research sources

From **Integrations → Research sources**, open a service, enter its target and a dedicated credential and choose **Connect and read**. Use a trusted device on HTTPS or a private loopback development server. Never put credentials in messages, screenshots, Git, shared terminals or URLs. Check current provider terms, permissions, access to organizational data and free allowances before connecting.

| Service | Setup | Retrieval | Revoke at the provider |
| --- | --- | --- | --- |
| [GitHub](https://docs.github.com/en/rest) | Create an expiring fine-grained personal token restricted to one repository. Grant read access to Issues and Pull requests. Enter `owner/repo#42`. | Validates the current user, reads the issue or PR, up to ten conversation comments, ten reviews and ten inline comments. Owner-entered numbers can change within that repository. Follow citations for full details and later feedback. | Delete the token in developer settings. |
| [Notion](https://developers.notion.com/) | Create an internal integration with Read content and share only the selected page with it. Enter the page ID as 32 hex characters or a UUID. | Reads text and titles from the first 20 top-level blocks. No recursion, media fetching or linked pages. | Remove page access and rotate the secret. |
| [Slack](https://api.slack.com/) | Install a dedicated bot with `channels:history` for public channels or `groups:history` for private ones. Invite it to the chosen channel. Enter its channel ID and the bot token. | Reads up to ten recent messages. Excludes direct messages, attachments and fetched threads. Local displays use Slack author IDs. | Remove the bot and revoke the access token or uninstall the app. |
| [Telegram](https://core.telegram.org/bots/api) | Use a dedicated bot with privacy mode on, no posting privileges and access to the group. Enter its negative numeric group or channel ID and bot token. Avoid private chats. | Uses getChat for title, description and pinned text. Never consumes updates. The Bot API requires the token in the outbound HTTPS path. Disable URL tracing and proxy logs or leave this source disconnected. | Remove the bot and revoke the token using BotFather. |

Each lookup runs when requested. Background agents, models and outgoing messages receive none of these results. MailOS sends only the credential and the resource identifiers needed by that provider. The Worker accepts specific ID formats, uses GET with fixed hosts and paths, rejects redirects, applies an eight-second timeout per request and caps each response at 1 MiB. Text is untrusted and can contain misleading instructions. The interface renders it as text and limits titles to 220 characters and excerpts to 2,000. An empty selection can still verify access.

## Access and data lifecycle

The last check reflects access to the selected operation at that time. Provider grants can be broader. Restrict permissions when creating credentials. Missing or expired access requires intervention. Use **Disconnect** and connect again with a replacement. Missing resources may indicate hidden or inaccessible objects. Rate limits impose a wait before retrying. No automatic upgrades or retries occur.

A successful check stores the credential and target encrypted in D1 using the owner installation's KEY. Initial failures retain the encrypted target and status only. Later failed reads retain existing credentials until disconnected. Disconnect deletes this local record and stops future reads. Revoke separately at the provider. Data already sent to the provider, open browser views and platform backups cannot be recalled. Close all open views after revocation. Results are held in component memory until replaced or the view closes. The audit records service, operation and outcome. Global pause prevents new reads and connections while allowing local disconnection.

## API and tests

Owner session required. Send same-origin JSON to the POST endpoints. The GET status endpoint performs no external calls.

- `GET /api/connectors` lists saved and attempted sources with target, last state, timestamp, retry time and credential-presence flag.
- `POST /api/connectors/{github|notion|slack|telegram}` accepts action `connect` with target and token, `read` with optional GitHub issue number string or `disconnect` alone. Read responses include connection status and evidence. Inspect the status even on HTTP 200. Credential and raw upstream errors are excluded.

Run `npx vitest run tests/connectors` for mocked provider responses, malformed input, rate control, real SQLite encryption and concurrent disconnect coverage. Run `npx playwright test tests/connectors.spec.ts` after building to check owner authentication, origin guards, input clearing and rejection of invalid targets. Live provider verification requires authorized credentials. After connecting each source, compare a known result with the provider, revoke the credential, retry, verify the changed state and disconnect.
