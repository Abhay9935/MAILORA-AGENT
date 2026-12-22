# Mailora connections

Open Integrations → Preview an export. Unzip archives first. Select one service and up to 10 UTF-8 files from it, up to 2 MB in total. Review up to 500 distinct entries. Choose Review as task, edit the proposed title and choose Save to Tasks. The file stays on the device. Only the approved title and source name are saved. Clear preview closes the file.

| Service | Local preview | Personal connection when enabled |
| --- | --- | --- |
| GitHub | Issues, pull requests or repositories in JSON | Repository names with no additional OAuth scopes |
| Slack | One channel day in JSON | Public channels using channels:read as the user |
| Notion | Markdown or database CSV | Page titles shared with a read-only integration |
| Outlook | CSV with Subject, or ICS event summaries | Inbox subjects with Mail.ReadBasic |
| Zoom | Meeting CSV with Topic or Meeting Topic | Upcoming meeting titles with meeting:read:list_meetings |
| Telegram | Single-chat JSON from Telegram Desktop | No personal account connection. Optional owner bot preview only |
| WhatsApp | Text chat without media, Android or iOS | No personal account connection. Optional owner Business profile only |

## Staging checklist

Each personal provider needs its own developer registration. Use only a free eligible account. Keep disabled when payment or a paid trial is requested. Set the redirect to the exact site origin followed by /api/services/callback/ and the case-sensitive service name in the table. For example, the GitHub path on the beta would be https://mailora-agent.pages.dev/api/services/callback/GitHub.

Use the server-only MAILORA_OAUTH_CLIENTS secret, a JSON object keyed by service name. Each entry has clientId, clientSecret and an enabled boolean. Validate one service at a time in a separate staging project. Never put secrets in chat or web client settings. Keep public connections disabled until validated.

Test cancellation, separate workspaces, reconnect, empty results, five-item previews, saving a task and disconnect. Access lasts at most 12 hours, with no automatic token refresh. Disconnect removes Mailora's copy. Revoke provider access separately. The owner-only MAILORA_READ_ONLY previews are separate. No Gmail scopes were added.
